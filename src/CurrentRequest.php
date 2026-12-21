<?php

namespace Emargareten\InertiaModal;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\Facade;
use Illuminate\Support\Facades\Route;

class CurrentRequest
{
    /**
     * Run the callback while the application handles another request, and optionally has
     * the router of another route as the current one.
     */
    public static function swap(Request $request, Closure $callback, ?Router $router = null): mixed
    {
        $current = request();
        $currentRouter = $router ? app('router') : null;

        static::set($request);

        if ($router) {
            Route::swap($router);
        }

        try {
            return $callback();
        } finally {
            static::set($current);

            if ($currentRouter) {
                Route::swap($currentRouter);
            }
        }
    }

    protected static function set(Request $request): void
    {
        app()->instance('request', $request);

        // The `Request` facade holds on to the request that it used before.
        Facade::clearResolvedInstance('request');
    }
}
