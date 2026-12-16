<?php
namespace App\Core;
class Auth {
    public static function token(array $user): string {
        $ttl=filter_var($_ENV['JWT_TTL']??3600,FILTER_VALIDATE_INT);
        if($ttl===false||$ttl<60||$ttl>2592000)throw new \RuntimeException('JWT_TTL must be between 60 and 2592000 seconds');
        $now=time();
        $header=self::b64(json_encode(['typ'=>'JWT','alg'=>'HS256'],JSON_THROW_ON_ERROR));
        $payload=self::b64(json_encode(['sub'=>(int)$user['id'],'role'=>$user['role'],'group_id'=>$user['group_id'] ? (int)$user['group_id'] : null,'iat'=>$now,'exp'=>$now+$ttl],JSON_THROW_ON_ERROR));
        $sig=self::b64(hash_hmac('sha256',"$header.$payload",self::secret(),true));
        return "$header.$payload.$sig";
    }
    public static function user(\PDO $db): array {
        $headers=function_exists('getallheaders')?getallheaders():[];
        $auth=$headers['Authorization']??$headers['authorization']??$_SERVER['HTTP_AUTHORIZATION']??$_SERVER['REDIRECT_HTTP_AUTHORIZATION']??'';
        if(!is_string($auth)||!preg_match('/^\s*Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\s*$/i',$auth,$m)) Response::json(['success'=>false,'message'=>'Bearer token required'],401);
        $parts=explode('.',$m[1]);
        if(count($parts)!==3) Response::json(['success'=>false,'message'=>'Invalid token'],401);
        [$head,$payload,$sig]=$parts;
        $expected=self::b64(hash_hmac('sha256',"$head.$payload",self::secret(),true));
        if(!hash_equals($expected,$sig)) Response::json(['success'=>false,'message'=>'Invalid token signature'],401);
        try {
            $header=json_decode(self::unb64($head),true,512,JSON_THROW_ON_ERROR);
            $data=json_decode(self::unb64($payload),true,512,JSON_THROW_ON_ERROR);
        } catch(\JsonException $e) {
            Response::json(['success'=>false,'message'=>'Invalid token'],401);
        }
        if(!is_array($header)||($header['alg']??null)!=='HS256'||($header['typ']??null)!=='JWT'||!is_array($data)||filter_var($data['sub']??null,FILTER_VALIDATE_INT)===false||(int)$data['sub']<1||!is_int($data['exp']??null)||$data['exp']<=time()) Response::json(['success'=>false,'message'=>'Token expired or invalid'],401);
        $q=$db->prepare("SELECT id,full_name,email,role,group_id,status FROM users WHERE id=?");
        $q->execute([$data['sub']]); $user=$q->fetch();
        if(!$user || $user['status']!=='active') Response::json(['success'=>false,'message'=>'Account is not active'],403);
        if($user['role']!=='admin'&&$user['group_id']===null) Response::json(['success'=>false,'message'=>'Account is not assigned to a group'],403);
        return $user;
    }
    public static function allow(array $user,array $roles): void {
        if(!in_array($user['role'],$roles,true)) Response::json(['success'=>false,'message'=>'You do not have permission'],403);
    }
    private static function b64(string $s): string { return rtrim(strtr(base64_encode($s),'+/','-_'),'='); }
    private static function unb64(string $s): string {
        $decoded=base64_decode(strtr($s,'-_','+/').str_repeat('=',(4-strlen($s)%4)%4),true);
        if($decoded===false)throw new \JsonException('Invalid base64 token segment');
        return $decoded;
    }
    private static function secret(): string {
        $secret=$_ENV['JWT_SECRET']??'';
        if(strlen($secret)<32)throw new \RuntimeException('JWT_SECRET must contain at least 32 characters');
        return $secret;
    }
}
