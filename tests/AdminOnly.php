<?php

namespace Emargareten\InertiaModal\Tests;

use Closure;
use Illuminate\Http\Request;

/**
 * Global middleware that keeps everyone out of the admin pages.
 */
class AdminOnly
{
    public function handle(Request $request, Closure $next): mixed
    {
        abort_if($request->is('admin/*'), 403);

        return $next($request);
    }
}
