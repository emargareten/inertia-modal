<?php

namespace Emargareten\InertiaModal;

use BackedEnum;
use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Contracts\Support\Responsable;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\ProvidesInertiaProperties;
use Inertia\Response;
use Inertia\ResponseFactory;
use Inertia\Support\Header;
use InvalidArgumentException;
use LogicException;
use ReflectionMethod;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;
use UnitEnum;

class Modal implements Responsable
{
    protected array $props;

    protected string $baseURL;

    protected bool $refreshBackdrop = false;

    protected bool $forceBase = false;

    public function __construct(
        protected BackedEnum|UnitEnum|string $component,
        array|Arrayable $props = []
    ) {
        $this->props = $props instanceof Arrayable ? $props->toArray() : $props;
    }

    /**
     * Set the URL for the backdrop page.
     */
    public function baseURL(string $url): static
    {
        $this->baseURL = $url;

        return $this;
    }

    /**
     * Set the URL for the backdrop page using a route name.
     */
    public function baseRoute(string $name, mixed $parameters = [], bool $absolute = true): static
    {
        return $this->baseURL(route($name, $parameters, $absolute));
    }

    /**
     * Set the URL for the backdrop page using a route action.
     */
    public function baseAction(array|string $action, mixed $parameters = [], bool $absolute = true): static
    {
        return $this->baseURL(action($action, $parameters, $absolute));
    }

    /**
     * Render the backdrop page again when the modal opens, instead of reusing the page
     * on the screen.
     */
    public function refreshBackdrop(bool $refresh = true): static
    {
        $this->refreshBackdrop = $refresh;

        return $this;
    }

    /**
     * Always close the modal to its base URL, instead of the page it was opened from.
     */
    public function forceBase(bool $force = true): static
    {
        $this->forceBase = $force;

        return $this;
    }

    /**
     * Add props to the modal.
     *
     * @param  string|array<string, mixed>|ProvidesInertiaProperties  $key
     */
    public function with($key, mixed $value = null): static
    {
        if ($key instanceof ProvidesInertiaProperties) {
            $this->props[] = $key;
        } elseif (is_array($key)) {
            $this->props = array_merge($this->props, $key);
        } else {
            $this->props[$key] = $value;
        }

        return $this;
    }

    public function toResponse($request)
    {
        return $this->render();
    }

    public function render(): SymfonyResponse
    {
        return $this->keepsPageOnScreen() ? $this->renderModal() : $this->renderBackdrop();
    }

    /**
     * Whether the client can show the modal over the page that is on the screen, without
     * any new props for that page.
     */
    protected function keepsPageOnScreen(): bool
    {
        if (! request()->header(Header::INERTIA) || Backdrop::for(request())) {
            return false;
        }

        return $this->isPartialVisit() ? ! $this->reloadsBackdrop() : ! $this->refreshBackdrop;
    }

    protected function isPartialVisit(): bool
    {
        return (bool) request()->header(Header::PARTIAL_COMPONENT);
    }

    /**
     * Whether a partial visit asks for props of the page behind the modal, such as its
     * deferred props. Inertia requests these from the URL of the modal.
     */
    protected function reloadsBackdrop(): bool
    {
        $only = $this->partialHeaderValues(Header::PARTIAL_ONLY);

        // Reloading everything with some exceptions includes the page, unlike opening a
        // modal that way.
        if ($only === []) {
            return request()->header('X-Inertia-Modal-Reload')
                || in_array('modal', $this->partialHeaderValues(Header::PARTIAL_EXCEPT), true);
        }

        return Arr::first($only, fn (string $path) => ! $this->isInModalResponse($path)) !== null;
    }

    /**
     * Whether a response with only the modal has the whole prop, which is the case for the
     * modal itself and for shared props. The page may add to a shared array, though, also
     * to one that a closure or another object only turns into when Inertia resolves it.
     */
    protected function isInModalResponse(string $path): bool
    {
        $value = [...Arr::undot($this->sharedProps()), 'modal' => true];

        foreach (explode('.', $path) as $name) {
            if (! is_array($value)) {
                return ! is_object($value);
            }

            if (! array_key_exists($name, $value)) {
                return false;
            }

            $value = $value[$name];
        }

        return ! is_array($value) && ! is_object($value);
    }

    /**
     * Render only the modal, which the client shows over the page on the screen.
     */
    protected function renderModal(): JsonResponse
    {
        $component = request()->header(Header::PARTIAL_COMPONENT) ?? $this->componentName();

        /** @var JsonResponse $response */
        $response = $this
            ->makeResponse($component, $this->sharedProps(), $this->modalProps())
            ->toResponse(request());

        return $response->header('X-Inertia-Modal', 'true');
    }

    /**
     * Get the shared props that modal responses include.
     */
    protected function sharedProps(): array
    {
        $excluded = Arr::wrap(config('inertia-modal.exclude_shared_props'));
        $nested = array_map(fn (string $name) => "{$name}.", $excluded);

        return Arr::where(
            Arr::except(Inertia::getShared(), $excluded),
            fn (mixed $value, int|string $key) => ! Str::startsWith((string) $key, $nested)
        );
    }

    /**
     * Render the page behind the modal together with the modal.
     */
    protected function renderBackdrop(): SymfonyResponse
    {
        // This modal is itself the backdrop of another modal.
        if ($backdrop = Backdrop::for(request())) {
            return $backdrop->moveTo($this->resolveBaseURL(), request())->render();
        }

        $url = $this->backdropURL();
        $response = (new Backdrop(request(), $url, $this->modalProps(), isBase: $url === ($this->baseURL ?? null)))->render();

        // The client has the page on the screen, so this only adds some props to it, unless
        // the route of the page responds with anything else.
        if ($this->isPartialVisit() && $response->headers->has(Header::INERTIA)) {
            $response->headers->set('X-Inertia-Modal', 'true');
            $response->headers->set('X-Inertia-Modal-Backdrop', $this->backdropURL());
        }

        return $response;
    }

    protected function backdropURL(): string
    {
        // A partial visit only adds props to the page on the screen. The client sends the
        // URL of that page with the data of the visit, or without it when no modal is open.
        if ($this->isPartialVisit()) {
            $onScreen = request()->header('X-Inertia-Modal-Backdrop')
                ?? Arr::last((new RedirectStack(request()))->urls());
        }

        return $onScreen ?? Arr::last($this->redirects());
    }

    /**
     * Create a response for a component whose name is already transformed. This uses a
     * copy of the response factory, which has the Inertia settings of the application.
     */
    protected function makeResponse(string $component, array $shared, array $props): Response
    {
        $factory = clone app(ResponseFactory::class);

        $factory->transformComponentUsing(null);
        $factory->flushShared();
        $factory->share($shared);

        return $factory->render($component, $props);
    }

    /**
     * Get the modal as a prop of the page. Its props in dot notation are passed next to
     * it as `modal.props.*`, for Inertia to nest them like any other prop.
     */
    protected function modalProps(): array
    {
        $redirects = $this->redirects();
        $dotted = Arr::where($this->props, fn (mixed $value, int|string $key) => str_contains((string) $key, '.'));

        $modal = [
            // A partial response only has the requested props, while the client always needs to
            // know which modal they belong to.
            'component' => Inertia::always($this->componentName()),
            'redirectURL' => $redirects[0],
            'props' => array_diff_key($this->props, $dotted),
            'key' => $this->modalKey(),
        ];

        if (count($redirects) > 1) {
            $modal['redirectStack'] = array_slice($redirects, 1);
        }

        // The client then always closes the modal to its base URL.
        if ($this->forceBase) {
            $modal['forceBase'] = true;
        }

        return ['modal' => $modal, ...Arr::prependKeysWith($dotted, 'modal.props.')];
    }

    /**
     * Get the component name after the application's component transformer.
     */
    protected function componentName(): string
    {
        // Inertia only does this while creating a response, which would also use up the
        // flags in the session that are meant for the actual response.
        $component = (new ReflectionMethod(ResponseFactory::class, 'transformComponent'))
            ->invoke(app(ResponseFactory::class), $this->component);

        $component = match (true) {
            $component instanceof BackedEnum => $component->value,
            $component instanceof UnitEnum => $component->name,
            default => $component,
        };

        if (! is_string($component)) {
            throw new InvalidArgumentException('Component argument must be of type string or a string BackedEnum');
        }

        return $component;
    }

    /**
     * Get the key that tells modals apart on the client. A new modal gets a new key, so
     * it does not take over the state and page metadata of the previous one.
     */
    protected function modalKey(): string
    {
        $currentKey = $this->showsCurrentModal() ? request()->header('X-Inertia-Modal-Key') : null;

        return $currentKey ?? (string) Str::uuid();
    }

    /**
     * Whether the response is for the modal that is already on the screen. This is the
     * case when the modal or a part of it is loaded again, and when it shows validation
     * errors: its form must stay mounted to receive Inertia's `onError` callback.
     */
    protected function showsCurrentModal(): bool
    {
        if (request()->header('X-Inertia-Modal-Reload')) {
            return true;
        }

        if (request()->hasSession() && request()->session()->has('errors')) {
            return true;
        }

        if (! $this->isPartialVisit() || ! $this->isRequestedFromModal()) {
            return false;
        }

        $only = $this->partialHeaderValues(Header::PARTIAL_ONLY);

        if ($only !== []) {
            return ! in_array('modal', $only, true)
                && Arr::first($only, fn (string $path) => str_starts_with($path, 'modal.')) !== null;
        }

        $except = $this->partialHeaderValues(Header::PARTIAL_EXCEPT);

        return $except !== [] && ! in_array('modal', $except, true);
    }

    /**
     * Whether the request is for the modal on the screen, rather than for another modal that
     * a partial visit leads to, such as the previous modal when this one closes. The client
     * sends the URL of the modal on the screen, which older clients do not.
     */
    protected function isRequestedFromModal(): bool
    {
        $url = request()->header('X-Inertia-Modal-URL');
        $path = fn (string $url) => rtrim(rawurldecode((string) parse_url($url, PHP_URL_PATH)), '/');

        return ! $url || $path($url) === $path(request()->url());
    }

    protected function partialHeaderValues(string $header): array
    {
        return array_filter(array_map('trim', explode(',', (string) request()->header($header))));
    }

    /**
     * Get the URLs to go to when the modal and the modals beneath it close, nearest
     * first. The last one is the backdrop page.
     *
     * @return non-empty-list<string>
     */
    protected function redirects(): array
    {
        if ($this->forceBase) {
            return [$this->resolveBaseURL()];
        }

        if ($urls = (new RedirectStack(request()))->urls()) {
            return $urls;
        }

        $isSentByClient = (bool) request()->header('X-Inertia-Modal-Redirect');
        $referer = request()->header(Header::INERTIA) && ! $isSentByClient ? request()->headers->get('referer') : null;

        return [$referer ?: $this->resolveBaseURL()];
    }

    protected function resolveBaseURL(): string
    {
        if (! isset($this->baseURL)) {
            throw new LogicException('Inertia modal responses must define a backdrop URL with baseURL(), baseRoute(), or baseAction().');
        }

        return $this->baseURL;
    }
}
