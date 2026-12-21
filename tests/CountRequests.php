<?php

namespace Emargareten\InertiaModal\Tests;

use Closure;
use Illuminate\Http\Request;

/**
 * Global middleware that counts the requests it handles.
 */
class CountRequests
{
    public static int $count = 0;

    public function handle(Request $request, Closure $next): mixed
    {
        static::$count++;

        return $next($request);
    }
}
