<?php
namespace App\Core;
class Router {
    private array $routes=[];
    public function get(string $path, callable $handler): void { $this->add('GET',$path,$handler); }
    public function post(string $path, callable $handler): void { $this->add('POST',$path,$handler); }
    public function put(string $path, callable $handler): void { $this->add('PUT',$path,$handler); }
    public function delete(string $path, callable $handler): void { $this->add('DELETE',$path,$handler); }
    private function add(string $method,string $path,callable $handler): void { $this->routes[] = [$method,$path,$handler]; }
    public function dispatch(string $method,string $uri): never {
        $allowedMethods = [];
        foreach ($this->routes as [$m,$pattern,$handler]) {
            $regex = '#^'.preg_replace('#\{([a-zA-Z_][a-zA-Z0-9_]*)\}#','(?P<$1>[0-9]+)', $pattern).'$#';
            if (preg_match($regex,$uri,$matches)) {
                $allowedMethods[] = $m;
                if ($m !== $method) {
                    continue;
                }
                $params=[]; foreach($matches as $k=>$v) if(is_string($k)) $params[$k]=$v;
                $handler($params); Response::json(['success'=>true],200);
            }
        }
        if ($allowedMethods) {
            header('Allow: '.implode(', ',array_unique($allowedMethods)));
            Response::json(['success'=>false,'message'=>'Method not allowed'],405);
        }
        Response::json(['success'=>false,'message'=>'Endpoint not found'],404);
    }
}
