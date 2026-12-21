<?php

namespace Emargareten\InertiaModal;

use Closure;
use Illuminate\Contracts\Http\Kernel as KernelContract;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Foundation\Http\Kernel;
use Illuminate\Foundation\Http\Middleware\TransformsRequest;
use Illuminate\Http\Request;
use Illuminate\Pipeline\Pipeline;
use Illuminate\Routing\Route as RoutingRoute;
use Illuminate\Routing\Router;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;
use Inertia\ResponseFactory;
use Symfony\Component\HttpFoundation\Response;

/**
 * The page behind a modal, which is rendered with the modal by sending a request for the
 * page through the global middleware of the application and the router.
 */
class Backdrop
{
    /**
     * The request for the modal that is shown over the page.
     */
    protected Request $modalRequest;

    /**
     * The router that has the route of the modal as the current one.
     */
    protected ?Router $modalRouter = null;

    /**
     * The middleware that the page skips, since the modal already ran it, with the instance
     * that the application had bound for it, if any.
     *
     * @var array<class-string, object|null>
     */
    protected array $skipped = [];

    /**
     * @param  Request  $request  The request that leads to the page.
     * @param  string  $url  The URL of the page.
     * @param  array<string, mixed>  $modal  The modal as a prop of the page.
     * @param  bool  $isBase  Whether the URL is the base URL of a modal, which the application
     *                        chose, rather than one that the browser sent.
     */
    public function __construct(
        protected Request $request,
        protected string $url,
        protected array $modal,
        protected bool $isBase = false
    ) {
        $this->modalRequest = $request;
    }

    /**
     * Get the backdrop that the request is for, if any.
     */
    public static function for(Request $request): ?self
    {
        return $request->attributes->get(self::class);
    }

    /**
     * Show the modal over the page at another URL, since this one turns out to be a modal
     * itself. Closing then leads to that modal first, and to the page after that.
     */
    public function moveTo(string $url, Request $request): self
    {
        $backdrop = new self($request, $url, $this->modal, isBase: true);

        $backdrop->modal['modal']['redirectStack'][] = $url;
        $backdrop->modalRequest = $this->modalRequest;
        $backdrop->modalRouter = $this->modalRouter;

        return $backdrop;
    }

    /**
     * Skip the middleware of the route of the page that the modal already ran. The router
     * found the route of the page, and is about to run its middleware.
     */
    public function routeMatched(RoutingRoute $route): void
    {
        $this->skip(app('router')->gatherRouteMiddleware($route));
    }

    public function render(): Response
    {
        $factory = app(ResponseFactory::class);
        $router = app('router');
        $this->modalRouter ??= $router;
        $request = $this->backdropRequest();
        $route = $this->modalRequest->route();
        $parameters = $route?->parameters;

        // The page may have the same route as the modal, and would then change the
        // parameters of that route. The modal keeps its own in a copy.
        if ($route) {
            $modalRoute = clone $route;
            $this->modalRequest->setRouteResolver(fn () => $modalRoute);
        }

        // The route of the page runs its own middleware, so let it use a copy.
        $backdropFactory = clone $factory;
        $backdropFactory->share((new ModalProps($this->modalRequest, $this->modalRouter))->bind($this->modal));

        Inertia::swap(new BackdropFactory($backdropFactory, $this->modalRequest, $this->modalRouter));
        app()->instance(ResponseFactory::class, $backdropFactory);

        // The router remembers the route of the page as the current one.
        Route::swap(clone $router);

        try {
            return CurrentRequest::swap($request, fn () => $this->dispatch($request));
        } finally {
            Inertia::swap($factory);
            Route::swap($router);

            foreach ($this->skipped as $middleware => $instance) {
                $instance ? app()->instance($middleware, $instance) : app()->forgetInstance($middleware);
            }

            if ($route) {
                $route->parameters = $parameters;
                $this->modalRequest->setRouteResolver(fn () => $route);
            }
        }
    }

    protected function backdropRequest(): Request
    {
        $request = Request::create(
            $this->url,
            Request::METHOD_GET,
            [],
            $this->request->cookies->all(),
            $this->request->files->all(),
            $this->request->server->all(),
            $this->request->getContent()
        );

        $request->headers->replace($this->request->headers->all());
        $request->attributes->set(self::class, $this);

        $request->setJson($this->request->json())
            ->setUserResolver($this->request->getUserResolver());

        if ($this->request->hasSession()) {
            $request->setLaravelSession($this->request->session());
        }

        return $request;
    }

    /**
     * Get the cookies as the browser sent them, before any middleware decrypted them, if
     * the request still tells.
     *
     * @return array<string, string>
     */
    protected function rawCookies(): array
    {
        $header = (string) $this->request->server('HTTP_COOKIE');

        if ($header === '') {
            return [];
        }

        $cookies = [];

        // The way PHP reads the header: the first of the cookies with the same name wins.
        foreach (explode(';', $header) as $cookie) {
            [$name, $value] = array_pad(explode('=', $cookie, 2), 2, null);
            $name = str_replace(['.', ' '], '_', urldecode(trim($name)));

            if ($name !== '' && $value !== null) {
                $cookies[$name] ??= urldecode($value);
            }
        }

        return $cookies;
    }

    /**
     * Send the request through the router, after the global middleware of the application.
     * The modal already went through all of it. The page does as well when the browser chose
     * it, so that the page cannot get past checks that run for every request, while the base
     * URL of a modal only gets the input cleaned up, without running everything twice.
     */
    protected function dispatch(Request $request): Response
    {
        $middleware = array_values(array_filter(
            $this->globalMiddleware(),
            fn (mixed $middleware) => ! $this->isBase || is_a($middleware, TransformsRequest::class, true)
        ));

        $this->skip($middleware);

        // Like for any request, the global middleware gets the cookies as the browser sent
        // them, such as the one that bypasses maintenance mode, while the middleware of the
        // route gets them like the middleware of the modal left them.
        $cookies = $request->cookies->all();
        $request->cookies->replace($this->rawCookies() ?: $cookies);

        return (new Pipeline(app()))
            ->send($request)
            ->through($middleware)
            ->then(function (Request $request) use ($cookies) {
                $request->cookies->replace($cookies);

                return app('router')->dispatch($request);
            });
    }

    /**
     * @return array<mixed>
     */
    protected function globalMiddleware(): array
    {
        /** @var Kernel $kernel */
        $kernel = app(KernelContract::class);

        return app()->shouldSkipMiddleware() ? [] : $kernel->getGlobalMiddleware();
    }

    /**
     * Skip the given middleware of the page if it prepares the session and cookies, and the
     * modal already did so. Running it again would undo changes to the session, drop the
     * data that was flashed for the next request, and encrypt cookies twice. The modal and
     * the page may each use their own version of these.
     *
     * @param  array<mixed>  $middleware
     */
    protected function skip(array $middleware): void
    {
        $ofModal = [
            ...$this->globalMiddleware(),
            ...$this->routeMiddleware($this->modalRequest->route()),
            ...$this->routeMiddleware($this->request->route()),
        ];

        foreach ([StartSession::class, EncryptCookies::class] as $type) {
            if ($this->ofType($type, $ofModal) === []) {
                continue;
            }

            foreach ($this->ofType($type, $middleware) as $name) {
                if (array_key_exists($name, $this->skipped)) {
                    continue;
                }

                $this->skipped[$name] = app()->resolved($name) && app()->isShared($name) ? app()->make($name) : null;

                app()->instance($name, fn (Request $request, Closure $next) => $next($request));
            }
        }
    }

    /**
     * @return array<mixed>
     */
    protected function routeMiddleware(?RoutingRoute $route): array
    {
        return $route ? app('router')->gatherRouteMiddleware($route) : [];
    }

    /**
     * @param  class-string  $type
     * @param  array<mixed>  $middleware
     * @return array<class-string>
     */
    protected function ofType(string $type, array $middleware): array
    {
        return array_values(array_filter($middleware, fn (mixed $name) => is_string($name) && is_a($name, $type, true)));
    }
}
