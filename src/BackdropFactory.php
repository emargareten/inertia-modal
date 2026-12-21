<?php

namespace Emargareten\InertiaModal;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Routing\Router;
use Illuminate\Support\Str;
use Inertia\ResponseFactory;
use ReflectionProperty;

/**
 * Stands in for Inertia's response factory behind the `Inertia` facade while a backdrop
 * is rendered, so that the page gets the URL of the modal instead of its own.
 *
 * This has to happen whenever a URL resolver is set, since the route of the backdrop
 * runs the Inertia middleware of the application, which may set one again.
 *
 * @mixin ResponseFactory
 */
class BackdropFactory
{
    public function __construct(
        protected ResponseFactory $factory,
        protected Request $modalRequest,
        protected ?Router $modalRouter = null
    ) {
        $this->resolveUrlUsing(
            (new ReflectionProperty(ResponseFactory::class, 'urlResolver'))->getValue($factory)
        );
    }

    public function resolveUrlUsing(?Closure $urlResolver = null): void
    {
        $urlResolver ??= $this->relativeURL(...);

        $this->factory->resolveUrlUsing(fn () => CurrentRequest::swap(
            $this->modalRequest,
            fn () => app()->call($urlResolver, ['request' => $this->modalRequest]),
            $this->modalRouter
        ));
    }

    /**
     * Get the URL that Inertia uses by default.
     */
    protected function relativeURL(Request $request): string
    {
        return Str::start(Str::after($request->getUri(), $request->getSchemeAndHttpHost()), '/');
    }

    public function __call(string $method, array $arguments): mixed
    {
        return $this->factory->{$method}(...$arguments);
    }
}
