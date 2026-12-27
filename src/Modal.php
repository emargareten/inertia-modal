<?php

namespace Emargareten\InertiaModal;

use BackedEnum;
use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Contracts\Support\Responsable;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Arr;
use Inertia\Inertia;
use Inertia\ProvidesInertiaProperties;
use Inertia\Response;
use Inertia\ResponseFactory;
use Inertia\Support\Header;
use Inertia\Support\SessionKey;
use InvalidArgumentException;
use LogicException;
use ReflectionMethod;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;
use UnitEnum;

class Modal implements Responsable
{
    /**
     * Holds the ID of the visit that was redirected with `withBasePage()`. Every visit has a new
     * one, so it does not have to be removed.
     */
    public const DIRECT_SESSION_KEY = 'inertia-modal.direct';

    protected array $props;

    protected string $baseUrl;

    protected bool $refreshPage = false;

    protected bool $showBasePage = false;

    protected bool $forceBase = false;

    public function __construct(
        protected BackedEnum|UnitEnum|string $component,
        array|Arrayable|ProvidesInertiaProperties $props = []
    ) {
        $this->props = match (true) {
            $props instanceof Arrayable => $props->toArray(),
            $props instanceof ProvidesInertiaProperties => [$props],
            default => $props,
        };
    }

    /**
     * Close the modal that sent the request, such as after deleting what it shows. The page behind
     * it then loads again. Without a modal, this redirects to the URL, or back.
     */
    public static function close(?string $url = null): SymfonyResponse
    {
        if (request()->hasHeader('X-Inertia-Modal-Redirect')) {
            // Older versions of Inertia only keep this for the next request after a redirect.
            if ($flash = Inertia::getFlashed()) {
                session()->flash(SessionKey::FLASH_DATA, $flash);
            }

            return response()->noContent()->header('X-Inertia-Modal-Close', 'true');
        }

        return $url === null ? back() : redirect($url);
    }

    /**
     * Set the URL for the backdrop page.
     */
    public function baseUrl(string $url): static
    {
        $this->baseUrl = $url;

        return $this;
    }

    /**
     * Set the URL for the backdrop page using a route name.
     */
    public function baseRoute(string $name, mixed $parameters = [], bool $absolute = true): static
    {
        return $this->baseUrl(route($name, $parameters, $absolute));
    }

    /**
     * Set the URL for the backdrop page using a route action.
     */
    public function baseAction(array|string $action, mixed $parameters = [], bool $absolute = true): static
    {
        return $this->baseUrl(action($action, $parameters, $absolute));
    }

    /**
     * Load the page behind the modal again when the modal opens. With `base: true`, the page of
     * the base URL takes its place, and the modal closes to that.
     */
    public function refreshPage(bool $refresh = true, bool $base = false): static
    {
        $this->refreshPage = $refresh;
        $this->showBasePage = $refresh && $base;

        return $this;
    }

    /**
     * Always close the modal to its base URL, instead of the page it was opened from.
     *
     * @deprecated Use `refreshPage(base: true)`, which also shows the page of the base URL.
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
        return $this->isOpenedDirectly() ? $this->renderDirectly() : $this->renderModal();
    }

    /**
     * Whether there is no page on the screen to show the modal over, such as after a refresh,
     * or the client asks for the page behind another modal, which turns out to be this modal.
     * A redirect with `withBasePage()` asks for the same, such as one from a login page.
     */
    protected function isOpenedDirectly(): bool
    {
        return ! request()->header(Header::INERTIA)
            || request()->header('X-Inertia-Modal-Direct')
            || self::isRedirectedDirectly();
    }

    /**
     * Whether the request follows a redirect with `withBasePage()`.
     */
    public static function isRedirectedDirectly(): bool
    {
        $visit = request()->header('X-Inertia-Modal-Visit');

        return $visit && request()->hasSession() && request()->session()->get(self::DIRECT_SESSION_KEY) === $visit;
    }

    /**
     * Render only the modal, with its own component as the one of the page, since Inertia and
     * the root template of the application may both load the file of that. The client does not
     * render it as a page: it shows the modal, and loads the page behind it from the base URL.
     */
    protected function renderDirectly(): SymfonyResponse
    {
        $props = $this->modalProps();
        $props['_modal']['direct'] = Inertia::always(true);

        // Inertia would report these now, while the page that shows them is not there yet. Older
        // versions of Inertia have no `pullFlashed()`.
        if ($flash = Inertia::getFlashed()) {
            $props['_modal']['flash'] = $flash;

            session()->forget(SessionKey::FLASH_DATA);
        }

        return $this->makeResponse($this->componentName(), $props)->toResponse(request());
    }

    /**
     * Render only the modal, which the client shows over the page on the screen.
     */
    protected function renderModal(): JsonResponse
    {
        $component = request()->header(Header::PARTIAL_COMPONENT) ?? $this->componentName();

        /** @var JsonResponse $response */
        $response = $this
            ->makeResponse($component, $this->modalProps())
            ->toResponse(request());

        return $response->header('X-Inertia-Modal', 'true');
    }

    /**
     * Create a response for a component whose name is already transformed. This uses a copy of
     * the response factory, which has the shared props and Inertia settings of the application.
     */
    protected function makeResponse(string $component, array $props): Response
    {
        $factory = clone app(ResponseFactory::class);

        $factory->transformComponentUsing(null);

        return $factory->render($component, $props);
    }

    /**
     * Get the modal as a prop of the page. Its props in dot notation are passed next to
     * it as `_modal.props.*`, for Inertia to nest them like any other prop.
     */
    protected function modalProps(): array
    {
        $dotted = Arr::where($this->props, fn (mixed $value, int|string $key) => str_contains((string) $key, '.'));

        $modal = [
            // A partial response only has the requested props, while the client always needs to
            // know which modal they belong to.
            'component' => Inertia::always($this->componentName()),
            // The client knows where the modal opened from, and closes it to there. This is for
            // when it opened from nowhere, such as from a shared link.
            'baseUrl' => Inertia::always($this->resolveBaseUrl()),
            'props' => array_diff_key($this->props, $dotted),
        ];

        // The client then always closes the modal to its base URL.
        if ($this->forceBase || $this->showBasePage) {
            $modal['forceBase'] = Inertia::always(true);
        }

        // The client then loads the page behind a new modal, once that is on the screen.
        if ($this->refreshPage) {
            $modal['refreshPage'] = true;
        }

        return ['_modal' => $modal, ...Arr::prependKeysWith($dotted, '_modal.props.')];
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

    protected function resolveBaseUrl(): string
    {
        if (! isset($this->baseUrl)) {
            throw new LogicException('Inertia modal responses must define a base URL with baseUrl(), baseRoute(), or baseAction().');
        }

        return $this->baseUrl;
    }
}
