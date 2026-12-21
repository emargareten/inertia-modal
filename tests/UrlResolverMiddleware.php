<?php

namespace Emargareten\InertiaModal\Tests;

use Closure;
use Illuminate\Http\Request;
use Inertia\Middleware;

class UrlResolverMiddleware extends Middleware
{
    public function urlResolver(): Closure
    {
        return fn (Request $request) => '/prefix'.$request->getRequestUri();
    }
}
