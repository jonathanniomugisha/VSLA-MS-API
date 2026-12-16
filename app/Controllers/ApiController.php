<?php
namespace App\Controllers;
use PDO;
use App\Core\Auth;
use App\Core\Request;
use App\Core\Response;

class ApiController {
    public function __construct(private PDO $db) {}
    private function auth(): array { return Auth::user($this->db); }
    private function input(array $required): array {
        $d=Request::body(); $errors=[];
        foreach($required as $field) {
            if (!array_key_exists($field, $d) || $d[$field] === null || $d[$field] === '') {
                $errors[$field]='This field is required';
                continue;
            }
            if (!is_string($d[$field]) && !is_int($d[$field]) && !is_float($d[$field])) {
                $errors[$field]='Must be a string or number';
                continue;
            }
            if (is_string($d[$field]) && trim($d[$field]) === '') {
                $errors[$field]='This field is required';
            }
        }
        if($errors) Response::json(['success'=>false,'message'=>'Validation failed','errors'=>$errors],422);
        return $d;
    }
    private function validateStringFields(array $data,array $fields,array $nullable=[]): void {
        foreach ($fields as $field) {
            if (!array_key_exists($field, $data)) continue;
            if ($data[$field] === null && in_array($field, $nullable, true)) continue;
            if (!is_string($data[$field])) {
                Response::json(['success'=>false,'message'=>'Validation failed','errors'=>[$field=>'Must be a string']],422);
            }
        }
    }
    private function validateTextLengths(array $data,array $limits): void {
        foreach ($limits as $field=>$maxLength) {
            if (isset($data[$field]) && is_string($data[$field]) && strlen($data[$field]) > $maxLength) {
                Response::json(['success'=>false,'message'=>'Validation failed','errors'=>[$field=>"Must be at most {$maxLength} characters"]],422);
            }
        }
    }
    private function positiveAmount($value,float $maximum=9999999999.99): bool {
        if ((!is_string($value) && !is_int($value) && !is_float($value)) || !is_numeric($value)) return false;
        $amount=(float)$value;
        return is_finite($amount) && $amount>0 && $amount<=$maximum;
    }
    private function audit(?array $u,string $action,string $entity,?int $id,array $details=[]): void {
        $q=$this->db->prepare("INSERT INTO audit_logs(user_id,action,entity,entity_id,details) VALUES(?,?,?,?,?)");
        $q->execute([$u['id']??null,$action,$entity,$id,json_encode($details,JSON_UNESCAPED_UNICODE|JSON_INVALID_UTF8_SUBSTITUTE|JSON_THROW_ON_ERROR)]);
    }
    private function groupScope(array $u): ?int { return $u['role']==='admin' ? null : (int)$u['group_id']; }
    private function optionalTextQuery(string $key,int $maxLength=100): ?string {
        if(!array_key_exists($key,$_GET))return null;
        if(!is_string($_GET[$key]))Response::json(['success'=>false,'message'=>"{$key} must be a string"],422);
        $value=trim($_GET[$key]);
        if($value==='')return null;
        if(strlen($value)>$maxLength)Response::json(['success'=>false,'message'=>"{$key} is too long"],422);
        return $value;
    }
    private function optionalIntQuery(string $key,int $minimum=1): ?int {
        if(!array_key_exists($key,$_GET))return null;
        if(!is_string($_GET[$key])&&!is_int($_GET[$key]))Response::json(['success'=>false,'message'=>"{$key} must be a scalar integer"],422);
        $value=filter_var($_GET[$key],FILTER_VALIDATE_INT);
        if($value===false||$value<$minimum)Response::json(['success'=>false,'message'=>"{$key} must be an integer of at least {$minimum}"],422);
        return $value;
    }
    private function optionalEnumQuery(string $key,array $allowed): ?string {
        $value=$this->optionalTextQuery($key,40);
        if($value!==null&&!in_array($value,$allowed,true))Response::json(['success'=>false,'message'=>"Invalid {$key}"],422);
        return $value;
    }
    private function optionalDateQuery(string $key): ?string {
        $value=$this->optionalTextQuery($key,10);
        if($value===null)return null;
        if(!$this->validDateValue($value))Response::json(['success'=>false,'message'=>"{$key} must use YYYY-MM-DD format"],422);
        return $value;
    }
    private function validDateValue(string $value): bool {
        $date=\DateTimeImmutable::createFromFormat('!Y-m-d',$value);
        $errors=\DateTimeImmutable::getLastErrors();
        return $date!==false&&($errors===false||($errors['warning_count']===0&&$errors['error_count']===0))&&$date->format('Y-m-d')===$value;
    }
    private function dateRange(): array {
        $from=$this->optionalDateQuery('from');$to=$this->optionalDateQuery('to');
        if($from!==null&&$to!==null&&$from>$to)Response::json(['success'=>false,'message'=>'from must be on or before to'],422);
        return [$from,$to];
    }
    private function listWindow(): array {
        $page=$this->optionalIntQuery('page')??1;$perPage=$this->optionalIntQuery('per_page')??25;
        if($page>1000000||$perPage>100)Response::json(['success'=>false,'message'=>'page must not exceed 1000000 and per_page must not exceed 100'],422);
        return ['page'=>$page,'per_page'=>$perPage,'offset'=>($page-1)*$perPage];
    }
    private function pageMetadata(int $page,int $perPage,int $total): array {
        return ['page'=>$page,'per_page'=>$perPage,'total'=>$total,'total_pages'=>(int)ceil($total/$perPage)];
    }
    private function scopedGroupConditions(array $u,string $column): array {
        $requestedGroupId=$this->optionalIntQuery('group_id');
        if($u['role']!=='admin'){
            $userGroupId=(int)($u['group_id']??0);
            if($requestedGroupId!==null&&$requestedGroupId!==$userGroupId)Response::json(['success'=>false,'message'=>'Forbidden'],403);
            return ["{$column} = ?",[$userGroupId]];
        }
        return $requestedGroupId===null?[null,[]]:["{$column} = ?",[$requestedGroupId]];
    }
    private function requestedGroupId(array $u): int {
        $groupId=$this->optionalIntQuery('group_id');
        if($groupId===null&&$u['role']==='member')$groupId=(int)$u['group_id'];
        if($groupId===null)Response::json(['success'=>false,'message'=>'group_id is required'],422);
        if($u['role']!=='admin'&&$groupId!==(int)$u['group_id'])Response::json(['success'=>false,'message'=>'Forbidden'],403);
        return $groupId;
    }
    private function addDateRange(array &$conditions,array &$params,string $column,?string $from,?string $to): void {
        if($from!==null){$conditions[]="{$column} >= ?";$params[]=$from;}
        if($to!==null){$conditions[]="{$column} < DATE_ADD(?, INTERVAL 1 DAY)";$params[]=$to;}
    }
    private function searchPattern(string $value): string {
        return '%'.strtr($value,['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
    }
    private function executePage(\PDOStatement $query,array $params,int $perPage,int $offset): void {
        foreach($params as $index=>$value)$query->bindValue($index+1,$value,is_int($value)?PDO::PARAM_INT:PDO::PARAM_STR);
        $query->bindValue(count($params)+1,$perPage,PDO::PARAM_INT);
        $query->bindValue(count($params)+2,$offset,PDO::PARAM_INT);
        $query->execute();
    }
    private function loanRepaymentBalance(array $loan): array {
        $q=$this->db->prepare("SELECT COALESCE(SUM(amount),0) FROM repayments WHERE loan_id=?");
        $q->execute([$loan['id']]);$paid=(float)$q->fetchColumn();
        $due=(float)$loan['principal']*(1+(float)$loan['interest_rate']/100);
        return ['due'=>$due,'paid'=>$paid,'remaining'=>max(0,$due-$paid)];
    }
    private function approvedRepaymentRequestsTotal(int $loanId): float {
        $q=$this->db->prepare("SELECT COALESCE(SUM(amount),0) FROM repayment_requests WHERE loan_id=? AND status='approved'");
        $q->execute([$loanId]);return (float)$q->fetchColumn();
    }
    private function abortTransaction(string $message,int $status): never {
        if($this->db->inTransaction())$this->db->rollBack();
        Response::json(['success'=>false,'message'=>$message],$status);
    }

    public function register(): never {
        $d=$this->input(['full_name','email','password']);
        $this->validateStringFields($d,['full_name','email','password','phone'],['phone']);
        $this->validateTextLengths($d,['full_name'=>120,'email'=>190,'phone'=>30,'password'=>72]);
        if(!filter_var($d['email'],FILTER_VALIDATE_EMAIL) || strlen($d['password'])<8) Response::json(['success'=>false,'message'=>'Use a valid email and password of 8 to 72 characters'],422);
        if(array_key_exists('group_id',$d) && $d['group_id']!==null && (filter_var($d['group_id'],FILTER_VALIDATE_INT)===false || (int)$d['group_id']<1)) Response::json(['success'=>false,'message'=>'group_id must be a positive integer'],422);
        if(!empty($d['group_id'])){$group=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$group->execute([(int)$d['group_id']]);if(!$group->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);}
        $q=$this->db->prepare("INSERT INTO users(full_name,email,phone,password_hash,role,group_id,status) VALUES(?,?,?,?, 'member', ?, 'pending')");
        try {$q->execute([trim($d['full_name']),strtolower(trim($d['email'])),$d['phone']??null,password_hash($d['password'],PASSWORD_DEFAULT),$d['group_id']??null]);}
        catch(\PDOException $e){if($e->getCode()==='23000')Response::json(['success'=>false,'message'=>'Email already exists or group is invalid'],409);throw $e;}
        $userId=(int)$this->db->lastInsertId();
        $this->audit(null,'registration_submitted','user',$userId,['email'=>$d['email'],'ip'=>$_SERVER['REMOTE_ADDR']??null]);
        Response::json(['success'=>true,'message'=>'Registration submitted. Wait for group approval.','data'=>['user_id'=>$userId]],201);
    }
    public function login(): never {
        $d=$this->input(['email','password']);
        $this->validateStringFields($d,['email','password']);
        $this->validateTextLengths($d,['password'=>72]);
        $q=$this->db->prepare("SELECT * FROM users WHERE email=?"); $q->execute([strtolower(trim($d['email']))]); $u=$q->fetch();
        if(!$u || !password_verify($d['password'],$u['password_hash'])) {
            $this->audit(null,'login_failed','auth',null,['email'=>$d['email'],'ip'=>$_SERVER['REMOTE_ADDR']??null]);
            Response::json(['success'=>false,'message'=>'Invalid credentials'],401);
        }
        if($u['status']!=='active') {
            $this->audit($u,'login_blocked','auth',(int)$u['id'],['status'=>$u['status'],'ip'=>$_SERVER['REMOTE_ADDR']??null]);
            Response::json(['success'=>false,'message'=>'Account is pending approval or suspended'],403);
        }
        $this->audit($u,'login_success','auth',(int)$u['id'],['ip'=>$_SERVER['REMOTE_ADDR']??null]);
        Response::json(['success'=>true,'data'=>['token'=>Auth::token($u),'token_type'=>'Bearer','expires_in'=>(int)($_ENV['JWT_TTL']??3600),'user'=>['id'=>(int)$u['id'],'full_name'=>$u['full_name'],'role'=>$u['role'],'group_id'=>$u['group_id']]]]);
    }
    public function me(): never { Response::json(['success'=>true,'data'=>$this->auth()]); }

    public function groups(): never {
        $u=$this->auth();Auth::allow($u,['admin']);$window=$this->listWindow();[$scope,$args]=$this->scopedGroupConditions($u,'g.id');$conditions=[];
        if($scope!==null)$conditions[]=$scope;
        $search=$this->optionalTextQuery('search');
        if($search!==null){$conditions[]="(g.name LIKE ? ESCAPE '!' OR g.location LIKE ? ESCAPE '!')";$pattern=$this->searchPattern($search);$args[]=$pattern;$args[]=$pattern;}
        $where=$conditions?' WHERE '.implode(' AND ',$conditions):'';
        $count=$this->db->prepare("SELECT COUNT(*) FROM vsla_groups g{$where}");$count->execute($args);$total=(int)$count->fetchColumn();
        $q=$this->db->prepare("SELECT g.*,u.full_name AS creator FROM vsla_groups g JOIN users u ON u.id=g.created_by{$where} ORDER BY g.id DESC LIMIT ? OFFSET ?");
        $this->executePage($q,$args,$window['per_page'],$window['offset']);
        Response::json(['success'=>true,'data'=>$q->fetchAll(),'pagination'=>$this->pageMetadata($window['page'],$window['per_page'],$total)]);
    }
    public function createGroup(): never {
        $u=$this->auth(); Auth::allow($u,['admin']);
        $d=$this->input(['name','location','share_value']);
        $this->validateStringFields($d,['name','location','meeting_day'],['meeting_day']);
        $this->validateTextLengths($d,['name'=>120,'location'=>180,'meeting_day'=>20]);
        if(!is_numeric($d['share_value']) || !is_finite((float)$d['share_value']) || (float)$d['share_value']<0 || (float)$d['share_value']>9999999999.99) Response::json(['success'=>false,'message'=>'share_value must be between zero and 9999999999.99'],422);
        $q=$this->db->prepare("INSERT INTO vsla_groups(name,location,meeting_day,share_value,created_by) VALUES(?,?,?,?,?)");
        try{$q->execute([trim($d['name']),trim($d['location']),$d['meeting_day']??null,$d['share_value'],$u['id']]);}
        catch(\PDOException $e){if($e->getCode()==='23000')Response::json(['success'=>false,'message'=>'Group name already exists or creator is invalid'],409);throw $e;}
        $id=(int)$this->db->lastInsertId();$this->audit($u,'create','group',$id);Response::json(['success'=>true,'data'=>['id'=>$id]],201);
    }
    public function showGroup(int $id): never {
        $u=$this->auth(); if($u['role']!=='admin' && (int)$u['group_id']!==$id) Response::json(['success'=>false,'message'=>'Forbidden'],403);
        $q=$this->db->prepare("SELECT * FROM vsla_groups WHERE id=?");$q->execute([$id]);$r=$q->fetch();if(!$r)Response::json(['success'=>false,'message'=>'Group not found'],404);Response::json(['success'=>true,'data'=>$r]);
    }
    public function updateGroup(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin','chairperson']);$d=Request::body();
        $this->validateStringFields($d,['name','location','meeting_day'],['meeting_day']);
        $this->validateTextLengths($d,['name'=>120,'location'=>180,'meeting_day'=>20]);
        if(!$d)Response::json(['success'=>false,'message'=>'At least one field is required'],422);
        if(array_key_exists('name',$d)&&trim($d['name'])==='')Response::json(['success'=>false,'message'=>'name cannot be empty'],422);
        if(array_key_exists('location',$d)&&trim($d['location'])==='')Response::json(['success'=>false,'message'=>'location cannot be empty'],422);
        if(array_key_exists('share_value',$d)&&(!is_numeric($d['share_value'])||!is_finite((float)$d['share_value'])||(float)$d['share_value']<0||(float)$d['share_value']>9999999999.99))Response::json(['success'=>false,'message'=>'share_value must be between zero and 9999999999.99'],422);
        $q=$this->db->prepare("UPDATE vsla_groups SET name=COALESCE(?,name),location=COALESCE(?,location),meeting_day=COALESCE(?,meeting_day),share_value=COALESCE(?,share_value) WHERE id=? AND (?='admin' OR id=?)");
        try{$q->execute([$d['name']??null,$d['location']??null,$d['meeting_day']??null,$d['share_value']??null,$id,$u['role'],$u['group_id']]);}
        catch(\PDOException $e){if($e->getCode()==='23000')Response::json(['success'=>false,'message'=>'Group name already exists'],409);throw $e;}
        if(!$q->rowCount())Response::json(['success'=>false,'message'=>'Group not found or unchanged'],404);$this->audit($u,'update','group',$id);Response::json(['success'=>true,'message'=>'Group updated']);
    }
    public function deleteGroup(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin']);$q=$this->db->prepare("DELETE FROM vsla_groups WHERE id=?");$q->execute([$id]);if(!$q->rowCount())Response::json(['success'=>false,'message'=>'Group not found'],404);$this->audit($u,'delete','group',$id);Response::json(['success'=>true,'message'=>'Group deleted']);
    }

    public function adminUsers(): never {
        $u=$this->auth();Auth::allow($u,['admin']);
        $window=$this->listWindow();$conditions=[];$params=[];
        $search=$this->optionalTextQuery('search');
        if($search!==null){$conditions[]="(full_name LIKE ? ESCAPE '!' OR email LIKE ? ESCAPE '!')";$pattern=$this->searchPattern($search);$params[]=$pattern;$params[]=$pattern;}
        $role=$this->optionalEnumQuery('role',['admin','chairperson','treasurer','secretary','auditor','member']);
        if($role!==null){$conditions[]='role=?';$params[]=$role;}
        $status=$this->optionalEnumQuery('status',['active','pending','suspended']);
        if($status!==null){$conditions[]='status=?';$params[]=$status;}
        $groupId=$this->optionalIntQuery('group_id');
        if($groupId!==null){$conditions[]='group_id=?';$params[]=$groupId;}
        $where=$conditions?' WHERE '.implode(' AND ',$conditions):'';
        $count=$this->db->prepare("SELECT COUNT(*) FROM users{$where}");$count->execute($params);$total=(int)$count->fetchColumn();
        $q=$this->db->prepare("SELECT id,full_name,email,phone,role,group_id,status,created_at FROM users{$where} ORDER BY id LIMIT ? OFFSET ?");
        $this->executePage($q,$params,$window['per_page'],$window['offset']);
        Response::json(['success'=>true,'data'=>$q->fetchAll(),'pagination'=>$this->pageMetadata($window['page'],$window['per_page'],$total)]);
    }
    public function showAdminUser(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin']);
        $q=$this->db->prepare("SELECT id,full_name,email,phone,role,group_id,status,created_at FROM users WHERE id=?");
        $q->execute([$id]);$user=$q->fetch();
        if(!$user)Response::json(['success'=>false,'message'=>'User not found'],404);
        Response::json(['success'=>true,'data'=>$user]);
    }
    public function createAdminUser(): never {
        $u=$this->auth();Auth::allow($u,['admin']);$d=$this->input(['full_name','email','password','role']);
        $this->validateStringFields($d,['full_name','email','password','phone','role','status'],['phone']);
        $this->validateTextLengths($d,['full_name'=>120,'email'=>190,'phone'=>30,'password'=>72]);
        $roles=['admin','chairperson','treasurer','secretary','auditor','member'];
        $statuses=['active','pending','suspended'];
        if(!filter_var($d['email'],FILTER_VALIDATE_EMAIL)||strlen($d['password'])<12)Response::json(['success'=>false,'message'=>'Use a valid email and password of 12 to 72 characters'],422);
        if(!in_array($d['role'],$roles,true))Response::json(['success'=>false,'message'=>'Invalid role'],422);
        $status=$d['status']??'active';
        if(!in_array($status,$statuses,true))Response::json(['success'=>false,'message'=>'Invalid status'],422);
        $groupId=null;
        if($d['role']!=='admin'){
            if(!isset($d['group_id'])||filter_var($d['group_id'],FILTER_VALIDATE_INT)===false||(int)$d['group_id']<1)Response::json(['success'=>false,'message'=>'A valid group_id is required for non-admin users'],422);
            $groupId=(int)$d['group_id'];$g=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$g->execute([$groupId]);
            if(!$g->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        }
        $q=$this->db->prepare("INSERT INTO users(full_name,email,phone,password_hash,role,group_id,status) VALUES(?,?,?,?,?,?,?)");
        try{$q->execute([trim($d['full_name']),strtolower(trim($d['email'])),$d['phone']??null,password_hash($d['password'],PASSWORD_DEFAULT),$d['role'],$groupId,$status]);}
        catch(\PDOException $e){if($e->getCode()==='23000')Response::json(['success'=>false,'message'=>'Email already exists or group is invalid'],409);throw $e;}
        $id=(int)$this->db->lastInsertId();$this->audit($u,'create','user',$id,['role'=>$d['role'],'group_id'=>$groupId,'status'=>$status]);
        Response::json(['success'=>true,'data'=>['id'=>$id]],201);
    }
    public function updateAdminUser(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin']);$d=Request::body();
        $this->validateStringFields($d,['full_name','email','phone','role','status'],['phone']);
        $this->validateTextLengths($d,['full_name'=>120,'email'=>190,'phone'=>30]);
        $q=$this->db->prepare("SELECT id,full_name,email,phone,role,group_id,status FROM users WHERE id=?");$q->execute([$id]);$existing=$q->fetch();
        if(!$existing)Response::json(['success'=>false,'message'=>'User not found'],404);
        if(!$d)Response::json(['success'=>false,'message'=>'At least one field is required'],422);
        $roles=['admin','chairperson','treasurer','secretary','auditor','member'];$statuses=['active','pending','suspended'];
        $role=$d['role']??$existing['role'];$status=$d['status']??$existing['status'];
        if(!in_array($role,$roles,true))Response::json(['success'=>false,'message'=>'Invalid role'],422);
        if(!in_array($status,$statuses,true))Response::json(['success'=>false,'message'=>'Invalid status'],422);
        $fullName=isset($d['full_name'])?trim($d['full_name']):$existing['full_name'];
        if(!is_string($fullName)||trim($fullName)==='')Response::json(['success'=>false,'message'=>'full_name cannot be empty'],422);
        $email=array_key_exists('email',$d)?strtolower(trim($d['email'])):$existing['email'];
        if(!filter_var($email,FILTER_VALIDATE_EMAIL))Response::json(['success'=>false,'message'=>'email must be a valid email address'],422);
        $phone=array_key_exists('phone',$d)?$d['phone']:$existing['phone'];
        $groupId=$role==='admin'?null:(array_key_exists('group_id',$d)?(filter_var($d['group_id'],FILTER_VALIDATE_INT)!==false?(int)$d['group_id']:null):($existing['group_id']===null?null:(int)$existing['group_id']));
        if($role!=='admin'){
            if($groupId===null||$groupId<1)Response::json(['success'=>false,'message'=>'A valid group_id is required for non-admin users'],422);
            $g=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$g->execute([$groupId]);
            if(!$g->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        }
        if((int)$u['id']===$id&&($role!=='admin'||$status!=='active'))Response::json(['success'=>false,'message'=>'You cannot deactivate or demote your own admin account'],409);
        if($existing['role']==='admin'&&$existing['status']==='active'&&($role!=='admin'||$status!=='active')){
            $admins=$this->db->prepare("SELECT COUNT(*) FROM users WHERE role='admin' AND status='active' AND id<>?");$admins->execute([$id]);
            if((int)$admins->fetchColumn()===0)Response::json(['success'=>false,'message'=>'Cannot deactivate or demote the last active admin'],409);
        }
        $update=$this->db->prepare("UPDATE users SET full_name=?,email=?,phone=?,role=?,group_id=?,status=? WHERE id=?");
        try{$update->execute([$fullName,$email,$phone,$role,$groupId,$status,$id]);}
        catch(\PDOException $e){if($e->getCode()==='23000')Response::json(['success'=>false,'message'=>'Email already exists'],409);throw $e;}
        $this->audit($u,'update','user',$id,['role'=>$role,'group_id'=>$groupId,'status'=>$status]);
        $updatedUser=$this->db->prepare("SELECT id,full_name,email,phone,role,group_id,status,created_at FROM users WHERE id=?");
        $updatedUser->execute([$id]);
        Response::json(['success'=>true,'message'=>'User updated','data'=>$updatedUser->fetch()]);
    }
    public function auditLogs(): never {
        $u=$this->auth();Auth::allow($u,['admin']);
        $limit=$this->optionalIntQuery('limit')??100;$offset=$this->optionalIntQuery('offset',0)??0;
        if($limit>200||$offset>10000000)Response::json(['success'=>false,'message'=>'limit must not exceed 200 and offset must not exceed 10000000'],422);
        $conditions=[];$params=[];
        $action=$this->optionalTextQuery('action',100);if($action!==null){$conditions[]='a.action=?';$params[]=$action;}
        $entity=$this->optionalTextQuery('entity',60);if($entity!==null){$conditions[]='a.entity=?';$params[]=$entity;}
        $userId=$this->optionalIntQuery('user_id');if($userId!==null){$conditions[]='a.user_id=?';$params[]=$userId;}
        [$from,$to]=$this->dateRange();$this->addDateRange($conditions,$params,'a.created_at',$from,$to);
        $where=$conditions?' WHERE '.implode(' AND ',$conditions):'';
        $fromSql=' FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id';
        $count=$this->db->prepare("SELECT COUNT(*){$fromSql}{$where}");$count->execute($params);$total=(int)$count->fetchColumn();
        $q=$this->db->prepare("SELECT a.id,a.user_id,u.full_name AS actor_name,a.action,a.entity,a.entity_id,a.details,a.created_at{$fromSql}{$where} ORDER BY a.id DESC LIMIT ? OFFSET ?");
        $this->executePage($q,$params,$limit,$offset);
        Response::json(['success'=>true,'data'=>$q->fetchAll(),'pagination'=>['limit'=>$limit,'offset'=>$offset,'total'=>$total]]);
    }

    public function members(): never {
        $u=$this->auth();$groupId=$this->optionalIntQuery('group_id');
        if($groupId===null)Response::json(['success'=>false,'message'=>'group_id is required'],422);
        if($u['role']!=='admin'&&$groupId!==(int)$u['group_id'])Response::json(['success'=>false,'message'=>'Forbidden'],403);
        $group=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$group->execute([$groupId]);
        if(!$group->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        $memberFilter=$u['role']==='member'?' AND id=?':'';$params=[$groupId];
        if($u['role']==='member')$params[]=(int)$u['id'];
        $q=$this->db->prepare("SELECT id,full_name,email,phone,role,group_id,status,created_at FROM users WHERE group_id=? AND role<>'admin'{$memberFilter} ORDER BY id");
        $q->execute($params);$members=$q->fetchAll();$total=count($members);
        Response::json(['success'=>true,'data'=>$members,'pagination'=>['page'=>1,'per_page'=>max($total,1),'total'=>$total,'total_pages'=>$total>0?1:0]]);
    }
    public function createMember(): never {
        $u=$this->auth();Auth::allow($u,['admin','chairperson','secretary']);$d=$this->input(['full_name','email','password','group_id']);
        $this->validateStringFields($d,['full_name','email','password','phone'],['phone']);
        $this->validateTextLengths($d,['full_name'=>120,'email'=>190,'phone'=>30,'password'=>72]);
        if(filter_var($d['group_id'],FILTER_VALIDATE_INT)===false||(int)$d['group_id']<1)Response::json(['success'=>false,'message'=>'group_id must be a positive integer'],422);
        if($u['role']!=='admin' && (int)$d['group_id']!==(int)$u['group_id'])Response::json(['success'=>false,'message'=>'Cannot add a member to another group'],403);
        $group=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$group->execute([(int)$d['group_id']]);if(!$group->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        if(!filter_var($d['email'],FILTER_VALIDATE_EMAIL)||strlen($d['password'])<8)Response::json(['success'=>false,'message'=>'Invalid email or password must be 8 to 72 characters'],422);
        $q=$this->db->prepare("INSERT INTO users(full_name,email,phone,password_hash,role,group_id,status) VALUES(?,?,?,?, 'member', ?, 'active')");
        try{$q->execute([trim($d['full_name']),strtolower(trim($d['email'])),$d['phone']??null,password_hash($d['password'],PASSWORD_DEFAULT),$d['group_id']]);}catch(\PDOException $e){if($e->getCode()==='23000')Response::json(['success'=>false,'message'=>'Email already exists or group invalid'],409);throw $e;}
        $id=(int)$this->db->lastInsertId();$this->audit($u,'create','user',$id,['role'=>'member','group_id'=>(int)$d['group_id'],'status'=>'active']);
        Response::json(['success'=>true,'data'=>['id'=>$id]],201);
    }
    public function showMember(int $id): never {
        $u=$this->auth();$q=$this->db->prepare("SELECT id,full_name,email,phone,role,group_id,status FROM users WHERE id=?");$q->execute([$id]);$r=$q->fetch();if(!$r)Response::json(['success'=>false,'message'=>'Member not found'],404);
        if($u['role']==='member'&&(int)$r['id']!==(int)$u['id'])Response::json(['success'=>false,'message'=>'Member not found'],404);
        if($u['role']!=='admin'&&(int)$r['group_id']!==(int)$u['group_id'])Response::json(['success'=>false,'message'=>'Forbidden'],403);Response::json(['success'=>true,'data'=>$r]);
    }
    public function updateMember(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin','chairperson','secretary']);$d=Request::body();
        $this->validateStringFields($d,['full_name','phone','status','role'],['phone']);
        $this->validateTextLengths($d,['full_name'=>120,'phone'=>30]);
        if(!$d)Response::json(['success'=>false,'message'=>'At least one field is required'],422);
        if(isset($d['full_name'])&&trim($d['full_name'])==='')Response::json(['success'=>false,'message'=>'full_name cannot be empty'],422);
        if(isset($d['status'])&&!in_array($d['status'],['active','pending','suspended'],true))Response::json(['success'=>false,'message'=>'Invalid status'],422);
        $q=$this->db->prepare("UPDATE users SET full_name=COALESCE(?,full_name),phone=COALESCE(?,phone),status=COALESCE(?,status),role=COALESCE(?,role) WHERE id=? AND (?='admin' OR group_id=?) AND role='member'");
        $role=$d['role']??null;if($role!==null && !in_array($role,['member','treasurer','secretary','auditor','chairperson'],true))Response::json(['success'=>false,'message'=>'Invalid role'],422);
        $q->execute([$d['full_name']??null,$d['phone']??null,$d['status']??null,$role,$id,$u['role'],$u['group_id']]);if(!$q->rowCount())Response::json(['success'=>false,'message'=>'Member not found or unchanged'],404);$this->audit($u,'update','user',$id,['role'=>$role,'status'=>$d['status']??null]);Response::json(['success'=>true,'message'=>'Member updated']);
    }
    public function approveMember(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin','chairperson']);$d=$this->input(['status']);
        if(!in_array($d['status'],['active','suspended'],true))Response::json(['success'=>false,'message'=>'Status must be active or suspended'],422);
        $q=$this->db->prepare("UPDATE users SET status=? WHERE id=? AND role='member' AND (?='admin' OR group_id=?)");
        $q->execute([$d['status'],$id,$u['role'],$u['group_id']]);
        if(!$q->rowCount())Response::json(['success'=>false,'message'=>'Pending member not found or unchanged'],404);
        $this->audit($u,'member_'.$d['status'],'member',$id);Response::json(['success'=>true,'message'=>'Member status updated']);
    }
    public function deleteMember(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin','chairperson']);$q=$this->db->prepare("DELETE FROM users WHERE id=? AND (?='admin' OR group_id=?) AND role='member'");$q->execute([$id,$u['role'],$u['group_id']]);if(!$q->rowCount())Response::json(['success'=>false,'message'=>'Member not found'],404);$this->audit($u,'delete','user',$id);Response::json(['success'=>true,'message'=>'Member deleted']);
    }

    public function savings(): never {
        $u=$this->auth();$groupId=$this->requestedGroupId($u);
        $group=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$group->execute([$groupId]);
        if(!$group->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        $memberFilter=$u['role']==='member'?' AND m.id=?':'';$params=[$groupId];
        if($u['role']==='member')$params[]=(int)$u['id'];
        $q=$this->db->prepare("SELECT m.id AS member_id,m.full_name AS member_name,m.role,m.status,s.id AS saving_id,s.amount,s.transaction_date,s.recorded_by,s.note FROM users m LEFT JOIN savings s ON s.member_id=m.id AND s.group_id=m.group_id WHERE m.group_id=? AND m.role<>'admin'{$memberFilter} ORDER BY m.id,s.transaction_date DESC,s.id DESC");
        $q->execute($params);$members=[];
        while($row=$q->fetch()){
            $memberId=(int)$row['member_id'];
            if(!isset($members[$memberId]))$members[$memberId]=['member_id'=>$memberId,'member_name'=>$row['member_name'],'role'=>$row['role'],'status'=>$row['status'],'savings'=>[]];
            if($row['saving_id']!==null)$members[$memberId]['savings'][]=['id'=>(int)$row['saving_id'],'amount'=>$row['amount'],'transaction_date'=>$row['transaction_date'],'recorded_by'=>$row['recorded_by']===null?null:(int)$row['recorded_by'],'note'=>$row['note']];
        }
        $data=array_values($members);
        Response::json(['success'=>true,'data'=>$data,'total'=>count($data)]);
    }
    public function savingsMembers(): never {
        $u=$this->auth();Auth::allow($u,['treasurer']);
        $q=$this->db->prepare("SELECT id,full_name FROM users WHERE group_id=? AND role='member' AND status='active' ORDER BY full_name,id");
        $q->execute([(int)$u['group_id']]);
        $members=array_map(static fn(array $member): array => ['member_id'=>(int)$member['id'],'full_name'=>$member['full_name']],$q->fetchAll());
        Response::json(['success'=>true,'data'=>$members,'total'=>count($members)]);
    }
    public function createSaving(): never {
        $u=$this->auth();Auth::allow($u,['treasurer']);$d=$this->input(['member_id','amount','transaction_date']);
        if(filter_var($d['member_id'],FILTER_VALIDATE_INT)===false||(int)$d['member_id']<1)Response::json(['success'=>false,'message'=>'member_id must be a positive integer'],422);
        if(!$this->positiveAmount($d['amount']))Response::json(['success'=>false,'message'=>'Amount must be greater than zero and within the supported range'],422);
        if(!is_string($d['transaction_date'])||!$this->validDateValue($d['transaction_date']))Response::json(['success'=>false,'message'=>'transaction_date must use YYYY-MM-DD format'],422);
        $this->validateStringFields($d,['note'],['note']);$this->validateTextLengths($d,['note'=>255]);
        $member=$this->db->prepare("SELECT id,group_id FROM users WHERE id=? AND role='member' AND status='active'");$member->execute([$d['member_id']]);$m=$member->fetch();if(!$m || (int)$m['group_id']!==(int)$u['group_id'])Response::json(['success'=>false,'message'=>'Active member not found in your group'],404);
        $q=$this->db->prepare("INSERT INTO savings(group_id,member_id,amount,transaction_date,recorded_by,note) VALUES(?,?,?,?,?,?)");$q->execute([$m['group_id'],$m['id'],$d['amount'],$d['transaction_date'],$u['id'],$d['note']??null]);$id=(int)$this->db->lastInsertId();$this->audit($u,'create','saving',$id,['member_id'=>(int)$m['id'],'amount'=>(float)$d['amount']]);Response::json(['success'=>true,'data'=>['id'=>$id]],201);
    }
    public function loans(): never {
        $u=$this->auth();$window=$this->listWindow();[$scope,$params]=$this->scopedGroupConditions($u,'l.group_id');$conditions=[];
        if($scope!==null)$conditions[]=$scope;
        $memberId=$this->optionalIntQuery('member_id');
        if($u['role']==='member'){
            if($memberId!==null&&$memberId!==(int)$u['id'])Response::json(['success'=>false,'message'=>'Forbidden'],403);
            $memberId=(int)$u['id'];
        }
        if($memberId!==null){$conditions[]='l.member_id=?';$params[]=$memberId;}
        $status=$this->optionalEnumQuery('status',['pending','approved','rejected','completed']);
        if($status!==null){$conditions[]='l.status=?';$params[]=$status;}
        [$from,$to]=$this->dateRange();$this->addDateRange($conditions,$params,'l.requested_at',$from,$to);
        $where=$conditions?' WHERE '.implode(' AND ',$conditions):'';
        $count=$this->db->prepare("SELECT COUNT(*) FROM loans l{$where}");$count->execute($params);$total=(int)$count->fetchColumn();
        $q=$this->db->prepare("SELECT l.*,m.full_name AS member_name FROM loans l JOIN users m ON m.id=l.member_id{$where} ORDER BY l.requested_at DESC,l.id DESC LIMIT ? OFFSET ?");
        $this->executePage($q,$params,$window['per_page'],$window['offset']);
        Response::json(['success'=>true,'data'=>$q->fetchAll(),'pagination'=>$this->pageMetadata($window['page'],$window['per_page'],$total)]);
    }
    public function createLoan(): never {
        $u=$this->auth();$d=$this->input(['principal','purpose']);$this->validateStringFields($d,['purpose']);$this->validateTextLengths($d,['purpose'=>255]);
        if(array_key_exists('member_id',$d)&&(filter_var($d['member_id'],FILTER_VALIDATE_INT)===false||(int)$d['member_id']<1))Response::json(['success'=>false,'message'=>'member_id must be a positive integer'],422);
        $memberId=$u['role']==='member'?(int)$u['id']:(int)($d['member_id']??0);
        if(!$memberId)Response::json(['success'=>false,'message'=>'member_id is required'],422);
        if(!$this->positiveAmount($d['principal']))Response::json(['success'=>false,'message'=>'Principal must be greater than zero and within the supported range'],422);
        $interestRate=$d['interest_rate']??0;
        if(!is_numeric($interestRate)||!is_finite((float)$interestRate)||(float)$interestRate<0||(float)$interestRate>999.99)Response::json(['success'=>false,'message'=>'interest_rate must be between 0 and 999.99'],422);
        $m=$this->db->prepare("SELECT id,group_id FROM users WHERE id=? AND role='member' AND status='active'");$m->execute([$memberId]);$member=$m->fetch();if(!$member||($u['role']!=='admin'&&(int)$member['group_id']!==(int)$u['group_id']))Response::json(['success'=>false,'message'=>'Active member not found in your group'],404);
        $q=$this->db->prepare("INSERT INTO loans(group_id,member_id,principal,interest_rate,purpose) VALUES(?,?,?,?,?)");$q->execute([$member['group_id'],$memberId,$d['principal'],$interestRate,trim($d['purpose'])]);$id=(int)$this->db->lastInsertId();$this->audit($u,'create','loan',$id,['member_id'=>$memberId,'principal'=>(float)$d['principal']]);Response::json(['success'=>true,'message'=>'Loan application submitted and awaiting approval','data'=>['id'=>$id,'status'=>'pending']],201);
    }
    public function showLoan(int $id): never {
        $u=$this->auth();$q=$this->db->prepare("SELECT * FROM loans WHERE id=? AND (?='admin' OR group_id=?) AND (?<>'member' OR member_id=?)");$q->execute([$id,$u['role'],$u['group_id'],$u['role'],$u['id']]);$r=$q->fetch();if(!$r)Response::json(['success'=>false,'message'=>'Loan not found'],404);Response::json(['success'=>true,'data'=>$r]);
    }
    public function decideLoan(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin','chairperson']);$d=$this->input(['status']);if(!in_array($d['status'],['approved','rejected'],true))Response::json(['success'=>false,'message'=>'Status must be approved or rejected'],422);
        $q=$this->db->prepare("UPDATE loans SET status=?,decision_by=?,decision_at=NOW() WHERE id=? AND status='pending' AND (?='admin' OR group_id=?)");$q->execute([$d['status'],$u['id'],$id,$u['role'],$u['group_id']]);if(!$q->rowCount())Response::json(['success'=>false,'message'=>'Pending loan not found'],404);$this->audit($u,'loan_'.$d['status'],'loan',$id);Response::json(['success'=>true,'message'=>'Loan decision saved']);
    }
    public function deleteLoan(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin','chairperson']);$q=$this->db->prepare("DELETE FROM loans WHERE id=? AND status='pending' AND (?='admin' OR group_id=?)");$q->execute([$id,$u['role'],$u['group_id']]);if(!$q->rowCount())Response::json(['success'=>false,'message'=>'Pending loan not found'],404);$this->audit($u,'delete','loan',$id);Response::json(['success'=>true,'message'=>'Loan deleted']);
    }

    public function repayments(): never {
        $u=$this->auth();$groupId=$this->requestedGroupId($u);
        $group=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$group->execute([$groupId]);
        if(!$group->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        $memberFilter=$u['role']==='member'?' AND r.member_id=?':'';$params=[$groupId];
        if($u['role']==='member')$params[]=(int)$u['id'];
        $q=$this->db->prepare("SELECT r.id,r.loan_id,r.member_id,m.full_name AS member_name,r.amount,r.paid_on,r.received_by,r.created_at FROM repayments r JOIN loans l ON l.id=r.loan_id JOIN users m ON m.id=r.member_id WHERE l.group_id=?{$memberFilter} ORDER BY r.paid_on DESC,r.id DESC");
        $q->execute($params);$records=$q->fetchAll();
        Response::json(['success'=>true,'data'=>$records,'total'=>count($records)]);
    }
    public function repaymentRequests(): never {
        $u=$this->auth();
        if($u['role']!=='member')Auth::allow($u,['admin','chairperson','treasurer','auditor']);
        $groupId=$this->requestedGroupId($u);
        $group=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$group->execute([$groupId]);
        if(!$group->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        $sql="SELECT r.id,r.loan_id,r.member_id,r.amount,r.status,r.requested_by,r.requested_at,r.decision_by,r.decision_at,r.decision_note,r.recorded_by,r.recorded_at,r.repayment_id,m.full_name AS member_name FROM repayment_requests r JOIN users m ON m.id=r.member_id WHERE r.group_id=?";
        $params=[$groupId];
        if($u['role']==='member'){$sql.=" AND r.member_id=?";$params[]=(int)$u['id'];}
        $q=$this->db->prepare("{$sql} ORDER BY m.id,r.requested_at DESC,r.id DESC");$q->execute($params);$members=[];
        while($row=$q->fetch()){
            $memberId=(int)$row['member_id'];
            if(!isset($members[$memberId]))$members[$memberId]=['member_id'=>$memberId,'member_name'=>$row['member_name'],'requests'=>[]];
            $members[$memberId]['requests'][]=['request_id'=>(int)$row['id'],'loan_id'=>(int)$row['loan_id'],'amount'=>$row['amount'],'status'=>$row['status'],'requested_by'=>(int)$row['requested_by'],'requested_at'=>$row['requested_at'],'decision_by'=>$row['decision_by']===null?null:(int)$row['decision_by'],'decision_at'=>$row['decision_at'],'decision_note'=>$row['decision_note'],'recorded_by'=>$row['recorded_by']===null?null:(int)$row['recorded_by'],'recorded_at'=>$row['recorded_at'],'repayment_id'=>$row['repayment_id']===null?null:(int)$row['repayment_id']];
        }
        $data=array_values($members);
        Response::json(['success'=>true,'data'=>$data,'total'=>count($data)]);
    }
    public function createRepaymentRequest(): never {
        $u=$this->auth();Auth::allow($u,['member','treasurer']);$d=$this->input(['loan_id','amount']);
        $loanId=filter_var($d['loan_id'],FILTER_VALIDATE_INT);
        if($loanId===false||$loanId<1)Response::json(['success'=>false,'message'=>'loan_id must be a positive integer'],422);
        if(!$this->positiveAmount($d['amount']))Response::json(['success'=>false,'message'=>'Amount must be greater than zero and within the supported range'],422);
        $amount=(float)$d['amount'];
        $q=$this->db->prepare("SELECT l.*,m.status AS member_status FROM loans l JOIN users m ON m.id=l.member_id WHERE l.id=? AND l.status='approved'");$q->execute([$loanId]);$loan=$q->fetch();
        if(!$loan||$loan['member_status']!=='active'||(int)$loan['group_id']!==(int)$u['group_id']||($u['role']==='member'&&(int)$loan['member_id']!==(int)$u['id']))Response::json(['success'=>false,'message'=>'Approved loan not found for this group or member'],404);
        $balance=$this->loanRepaymentBalance($loan);$reserved=$this->approvedRepaymentRequestsTotal((int)$loan['id']);
        if($amount>$balance['remaining']-$reserved+0.0001)Response::json(['success'=>false,'message'=>'Repayment request exceeds the available loan balance'],422);
        $q=$this->db->prepare("INSERT INTO repayment_requests(group_id,loan_id,member_id,amount,requested_by) VALUES(?,?,?,?,?)");
        $q->execute([$loan['group_id'],$loan['id'],$loan['member_id'],$amount,$u['id']]);$id=(int)$this->db->lastInsertId();
        $this->audit($u,'create','repayment_request',$id,['loan_id'=>(int)$loan['id'],'member_id'=>(int)$loan['member_id'],'amount'=>$amount]);
        Response::json(['success'=>true,'data'=>['request_id'=>$id,'status'=>'pending']],201);
    }
    public function decideRepaymentRequest(int $id): never {
        $u=$this->auth();Auth::allow($u,['chairperson']);$d=$this->input(['status']);
        if(!in_array($d['status'],['approved','rejected'],true))Response::json(['success'=>false,'message'=>'Status must be approved or rejected'],422);
        $note=$d['decision_note']??null;
        if($note!==null&&(!is_string($note)||strlen($note)>255))Response::json(['success'=>false,'message'=>'decision_note must be a string of at most 255 characters'],422);
        $this->db->beginTransaction();
        try {
            $q=$this->db->prepare("SELECT * FROM repayment_requests WHERE id=? AND group_id=? FOR UPDATE");$q->execute([$id,$u['group_id']]);$request=$q->fetch();
            if(!$request)$this->abortTransaction('Repayment request not found',404);
            if($request['status']!=='pending')$this->abortTransaction('Repayment request is no longer pending',409);
            if($d['status']==='approved'){
                $q=$this->db->prepare("SELECT * FROM loans WHERE id=? AND group_id=? FOR UPDATE");$q->execute([$request['loan_id'],$request['group_id']]);$loan=$q->fetch();
                if(!$loan||$loan['status']!=='approved')$this->abortTransaction('Approved loan is no longer available',409);
                $balance=$this->loanRepaymentBalance($loan);$reserved=$this->approvedRepaymentRequestsTotal((int)$loan['id']);
                if((float)$request['amount']>$balance['remaining']-$reserved+0.0001)$this->abortTransaction('Repayment request exceeds the available loan balance',422);
            }
            $q=$this->db->prepare("UPDATE repayment_requests SET status=?,decision_by=?,decision_at=NOW(),decision_note=? WHERE id=?");
            $q->execute([$d['status'],$u['id'],$note,$id]);
            $this->audit($u,'repayment_request_'.$d['status'],'repayment_request',$id,['loan_id'=>(int)$request['loan_id'],'amount'=>(float)$request['amount']]);
            $this->db->commit();
        }catch(\Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
        Response::json(['success'=>true,'message'=>'Repayment request '.$d['status']]);
    }
    public function createRepayment(): never {
        $u=$this->auth();Auth::allow($u,['treasurer']);$d=$this->input(['request_id','paid_on']);
        $requestId=filter_var($d['request_id'],FILTER_VALIDATE_INT);
        if($requestId===false||$requestId<1)Response::json(['success'=>false,'message'=>'request_id must be a positive integer'],422);
        if(!is_string($d['paid_on'])||!$this->validDateValue($d['paid_on']))Response::json(['success'=>false,'message'=>'paid_on must use YYYY-MM-DD format'],422);
        $this->db->beginTransaction();
        try {
            $q=$this->db->prepare("SELECT * FROM repayment_requests WHERE id=? AND group_id=? FOR UPDATE");$q->execute([$requestId,$u['group_id']]);$request=$q->fetch();
            if(!$request)$this->abortTransaction('Repayment request not found',404);
            if($request['status']!=='approved')$this->abortTransaction('Only approved repayment requests can be recorded',409);
            $q=$this->db->prepare("SELECT * FROM loans WHERE id=? AND group_id=? FOR UPDATE");$q->execute([$request['loan_id'],$request['group_id']]);$loan=$q->fetch();
            if(!$loan||$loan['status']!=='approved')$this->abortTransaction('Approved loan is no longer available',409);
            $balance=$this->loanRepaymentBalance($loan);$amount=(float)$request['amount'];
            if($amount>$balance['remaining']+0.0001)$this->abortTransaction('Repayment request exceeds the outstanding loan balance',422);
            $q=$this->db->prepare("INSERT INTO repayments(loan_id,member_id,amount,paid_on,received_by) VALUES(?,?,?,?,?)");
            $q->execute([$loan['id'],$request['member_id'],$amount,$d['paid_on'],$u['id']]);$repaymentId=(int)$this->db->lastInsertId();
            $paidAfter=$balance['paid']+$amount;
            if($paidAfter>=$balance['due']-0.0001){$q=$this->db->prepare("UPDATE loans SET status='completed' WHERE id=?");$q->execute([$loan['id']]);}
            $q=$this->db->prepare("UPDATE repayment_requests SET status='recorded',recorded_by=?,recorded_at=NOW(),repayment_id=? WHERE id=?");
            $q->execute([$u['id'],$repaymentId,$requestId]);
            $this->audit($u,'create','repayment',$repaymentId,['request_id'=>$requestId,'loan_id'=>(int)$loan['id'],'amount'=>$amount]);
            $this->db->commit();
        }catch(\Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
        Response::json(['success'=>true,'data'=>['repayment_id'=>$repaymentId,'request_id'=>$requestId,'amount'=>$amount,'outstanding_balance'=>max(0,$balance['due']-$paidAfter)]],201);
    }

    public function fines(): never {
        $u=$this->auth();$groupId=$this->requestedGroupId($u);
        $group=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$group->execute([$groupId]);
        if(!$group->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        $memberFilter=$u['role']==='member'?' AND f.member_id=?':'';$params=[$groupId];
        if($u['role']==='member')$params[]=(int)$u['id'];
        $q=$this->db->prepare("SELECT f.id,f.member_id,f.reason,f.amount,f.assigned_on,f.status,m.full_name AS member_name FROM fines f JOIN users m ON m.id=f.member_id WHERE f.group_id=?{$memberFilter} ORDER BY m.id,f.assigned_on DESC,f.id DESC");
        $q->execute($params);$members=[];
        while($row=$q->fetch()){
            $memberId=(int)$row['member_id'];
            if(!isset($members[$memberId]))$members[$memberId]=['member_id'=>$memberId,'member_name'=>$row['member_name'],'fines'=>[]];
            $members[$memberId]['fines'][]=['id'=>(int)$row['id'],'reason'=>$row['reason'],'amount'=>$row['amount'],'assigned_on'=>$row['assigned_on'],'status'=>$row['status']];
        }
        $data=array_values($members);
        Response::json(['success'=>true,'data'=>$data,'total'=>count($data)]);
    }
    public function createFine(): never {
        $u=$this->auth();Auth::allow($u,['admin','chairperson','secretary']);$d=$this->input(['member_id','reason','amount','assigned_on']);
        $this->validateStringFields($d,['reason','assigned_on']);$this->validateTextLengths($d,['reason'=>255]);
        if(filter_var($d['member_id'],FILTER_VALIDATE_INT)===false||(int)$d['member_id']<1)Response::json(['success'=>false,'message'=>'member_id must be a positive integer'],422);
        if(!$this->positiveAmount($d['amount']))Response::json(['success'=>false,'message'=>'Amount must be greater than zero and within the supported range'],422);
        if(!$this->validDateValue($d['assigned_on']))Response::json(['success'=>false,'message'=>'assigned_on must use YYYY-MM-DD format'],422);
        if(trim($d['reason'])==='')Response::json(['success'=>false,'message'=>'reason cannot be empty'],422);
        $m=$this->db->prepare("SELECT id,group_id FROM users WHERE id=? AND status='active'");$m->execute([$d['member_id']]);$member=$m->fetch();if(!$member||($u['role']!=='admin'&&(int)$member['group_id']!==(int)$u['group_id']))Response::json(['success'=>false,'message'=>'Member not found in your group'],404);
        $q=$this->db->prepare("INSERT INTO fines(group_id,member_id,reason,amount,assigned_by,assigned_on) VALUES(?,?,?,?,?,?)");$q->execute([$member['group_id'],$member['id'],$d['reason'],$d['amount'],$u['id'],$d['assigned_on']]);$id=(int)$this->db->lastInsertId();$this->audit($u,'create','fine',$id,['member_id'=>(int)$member['id'],'amount'=>(float)$d['amount']]);Response::json(['success'=>true,'data'=>['id'=>$id]],201);
    }
    public function updateFine(int $id): never {
        $u=$this->auth();Auth::allow($u,['admin','treasurer']);$d=$this->input(['status']);$this->validateStringFields($d,['status']);if(!in_array($d['status'],['paid','waived'],true))Response::json(['success'=>false,'message'=>'Status must be paid or waived'],422);
        $q=$this->db->prepare("UPDATE fines SET status=? WHERE id=? AND status='unpaid' AND (?='admin' OR group_id=?)");$q->execute([$d['status'],$id,$u['role'],$u['group_id']]);if(!$q->rowCount())Response::json(['success'=>false,'message'=>'Unpaid fine not found'],404);$this->audit($u,'fine_'.$d['status'],'fine',$id);Response::json(['success'=>true,'message'=>'Fine status updated']);
    }
    public function groupSummary(): never {
        $u=$this->auth();$requestedGroupId=$this->optionalIntQuery('group_id');
        if($u['role']==='admin')$gid=$requestedGroupId??0;
        else{$gid=(int)$u['group_id'];if($requestedGroupId!==null&&$requestedGroupId!==$gid)Response::json(['success'=>false,'message'=>'Forbidden'],403);}
        if(!$gid)Response::json(['success'=>false,'message'=>'group_id is required for admin'],422);
        $group=$this->db->prepare("SELECT id FROM vsla_groups WHERE id=?");$group->execute([$gid]);if(!$group->fetchColumn())Response::json(['success'=>false,'message'=>'Group not found'],404);
        $q=$this->db->prepare("SELECT (SELECT COUNT(*) FROM users WHERE group_id=? AND status='active') AS active_members,(SELECT COALESCE(SUM(amount),0) FROM savings WHERE group_id=?) AS total_savings,(SELECT COALESCE(SUM(principal),0) FROM loans WHERE group_id=? AND status IN ('approved','completed')) AS approved_loan_principal,(SELECT COALESCE(SUM(f.amount),0) FROM fines f WHERE group_id=? AND status='unpaid') AS unpaid_fines");
        $q->execute([$gid,$gid,$gid,$gid]);Response::json(['success'=>true,'data'=>$q->fetch()]);
    }
}
