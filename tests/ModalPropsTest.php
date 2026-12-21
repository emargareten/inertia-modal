<?php

namespace Emargareten\InertiaModal\Tests;

use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Contracts\Support\Responsable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Pagination\CursorPaginator;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;
use Inertia\Middleware;
use Inertia\PropertyContext;
use Inertia\ProvidesInertiaProperties;
use Inertia\ProvidesInertiaProperty;
use Inertia\RenderContext;
use Inertia\ScrollMetadata;

class ModalPropsTest extends TestCase
{
    /**
     * Get the page when a modal with the props is opened directly, over a page that has
     * another tab in its URL.
     */
    private function page(array $props, array $headers = []): array
    {
        Route::middleware([StartSession::class, Middleware::class])->group(function () use ($props) {
            Route::get('items', fn () => Inertia::render('Items', [
                'tab' => fn () => request('tab'),
                'late' => Inertia::defer(fn () => request('tab')),
            ]));
            Route::get('items/{id}', fn () => Inertia::modal('Item', $props)->baseURL('/items?tab=page'))->name('item');
        });

        $response = $this->get('/items/7?tab=modal&page=2', $headers)->assertSuccessful();

        return $headers === [] ? $response->viewData('page') : $response->json();
    }

    private function modalProps(array $props): array
    {
        $page = $this->page($props);

        $this->assertSame('page', $page['props']['tab']);

        return $page['props']['modal']['props'];
    }

    public function test_closures_use_the_request_of_the_modal()
    {
        $this->assertSame(
            ['tab' => 'modal', 'injected' => 'modal', 'id' => '7', 'nested' => ['tab' => 'modal'], 'dotted' => ['tab' => 'modal']],
            $this->modalProps([
                'tab' => fn () => request('tab'),
                'injected' => fn (Request $request) => $request->query('tab'),
                'id' => fn () => request()->route('id'),
                'nested' => fn () => ['tab' => fn () => request('tab')],
                'dotted.tab' => fn () => request('tab'),
            ])
        );
    }

    public function test_prop_types_use_the_request_of_the_modal()
    {
        $page = $this->page([
            'always' => Inertia::always(fn () => request('tab')),
            'merged' => Inertia::merge(fn () => [request('tab')]),
            'once' => Inertia::once(fn () => request('tab')),
            'returned' => fn () => Inertia::merge(fn () => [request('tab')]),
            'deferred' => Inertia::defer(fn () => request('tab')),
        ]);

        $this->assertSame(
            ['always' => 'modal', 'merged' => ['modal'], 'once' => 'modal', 'returned' => ['modal']],
            $page['props']['modal']['props']
        );
        $this->assertSame(['modal.props.merged', 'modal.props.returned'], $page['mergeProps']);
        $this->assertSame(['modal.props.once'], array_keys($page['onceProps']));
        $this->assertEqualsCanonicalizing(['late', 'modal.props.deferred'], $page['deferredProps']['default']);
    }

    public function test_props_that_load_later_use_the_request_of_the_modal()
    {
        $page = $this->page([
            'deferred' => Inertia::defer(fn () => request('tab')),
            'optional' => Inertia::optional(fn () => request('tab')),
        ], [
            'X-Inertia' => true,
            'X-Inertia-Partial-Component' => 'Items',
            'X-Inertia-Partial-Data' => 'late,modal.props.deferred,modal.props.optional',
            'X-Inertia-Modal-Backdrop' => 'http://localhost/items?tab=page',
        ]);

        $this->assertSame('page', $page['props']['late']);
        $this->assertSame(['deferred' => 'modal', 'optional' => 'modal'], $page['props']['modal']['props']);
    }

    public function test_resources_use_the_request_of_the_modal()
    {
        $resource = new class(null) extends JsonResource
        {
            public static $wrap = null;

            public function toArray(Request $request): array
            {
                return ['tab' => $request->query('tab')];
            }
        };

        $this->assertSame(
            ['resource' => ['tab' => 'modal'], 'returned' => ['tab' => 'modal']],
            $this->modalProps(['resource' => $resource, 'returned' => fn () => $resource])
        );
    }

    public function test_objects_that_turn_into_an_array_are_not_resources()
    {
        $data = new class implements Arrayable, Responsable
        {
            public function toArray(): array
            {
                return ['from' => 'array'];
            }

            public function toResponse($request): JsonResponse
            {
                return new JsonResponse(['data' => ['from' => 'response']]);
            }
        };

        $this->assertSame(['data' => ['from' => 'array']], $this->modalProps(['data' => $data]));
    }

    public function test_objects_that_turn_into_an_array_use_the_request_of_the_modal()
    {
        $tab = new class implements Arrayable
        {
            public function toArray(): array
            {
                return ['tab' => request('tab')];
            }
        };

        $this->assertSame(['tab' => ['tab' => 'modal'], 'returned' => ['tab' => 'modal']], $this->modalProps([
            'tab' => $tab,
            'returned' => fn () => $tab,
        ]));
    }

    public function test_props_use_the_route_of_the_modal()
    {
        $this->assertSame(['route' => 'item'], $this->modalProps(['route' => fn () => Route::currentRouteName()]));
    }

    public function test_scroll_props_with_resources_use_the_request_of_the_modal()
    {
        $page = $this->page([
            'items' => Inertia::scroll(fn () => TabResource::collection(new LengthAwarePaginator(['a'], 6, 2))),
        ]);

        $this->assertSame([['item' => 'a', 'tab' => 'modal']], $page['props']['modal']['props']['items']['data']);
        $this->assertSame(2, $page['scrollProps']['modal.props.items']['currentPage']);
    }

    public function test_scroll_props_use_the_request_of_the_modal()
    {
        $items = fn () => new LengthAwarePaginator(['c'], 6, 2);
        $cursors = fn () => new CursorPaginator(['c'], 2);

        $page = $this->page([
            'items' => Inertia::scroll($items),
            'loaded' => Inertia::scroll($items()),
            'custom' => Inertia::scroll($items, metadata: fn ($items) => new ScrollMetadata('page', currentPage: request('page').$items->total())),
            'cursors' => Inertia::scroll($cursors),
        ]);

        $this->assertSame(['c'], $page['props']['modal']['props']['items']['data']);
        $this->assertSame(
            ['pageName' => 'page', 'previousPage' => 1, 'nextPage' => 3, 'currentPage' => 2, 'reset' => false],
            $page['scrollProps']['modal.props.items']
        );
        $this->assertSame('26', $page['scrollProps']['modal.props.custom']['currentPage']);
        $this->assertSame(['c'], $page['props']['modal']['props']['cursors']['data']);
        $this->assertContains('modal.props.items.data', $page['mergeProps']);
    }

    public function test_property_providers_use_the_request_of_the_modal()
    {
        $property = new class implements ProvidesInertiaProperty
        {
            public function toInertiaProperty(PropertyContext $prop): mixed
            {
                return [$prop->key, $prop->request->query('tab'), request('tab')];
            }
        };

        $properties = new class implements ProvidesInertiaProperties
        {
            public function toInertiaProperties(RenderContext $context): iterable
            {
                return ['provided' => $context->request->query('tab'), 'lazy' => fn () => request('tab')];
            }
        };

        $this->assertSame(
            ['property' => ['modal.props.property', 'modal', 'modal'], 'provided' => 'modal', 'lazy' => 'modal'],
            $this->modalProps(['property' => $property, $properties])
        );
    }

    public function test_scroll_props_that_the_application_resolved_are_kept()
    {
        Route::middleware([StartSession::class, Middleware::class])->group(function () {
            Route::get('items', fn () => Inertia::render('Items'));
            Route::get('items/{id}', function () {
                $items = Inertia::scroll(fn () => new LengthAwarePaginator(['c'], 6, 2));
                $items->metadata();

                return Inertia::modal('Item', ['items' => $items])->baseURL('/items');
            });
        });

        $page = $this->get('/items/7?page=2')->assertSuccessful()->viewData('page');

        $this->assertSame(['c'], $page['props']['modal']['props']['items']['data']);
        $this->assertSame(2, $page['scrollProps']['modal.props.items']['currentPage']);
    }

    public function test_property_providers_that_turn_into_an_array_still_provide_props()
    {
        $properties = new class implements Arrayable, ProvidesInertiaProperties
        {
            public function toArray(): array
            {
                return ['wrong' => true];
            }

            public function toInertiaProperties(RenderContext $context): iterable
            {
                return ['provided' => $context->request->query('tab')];
            }
        };

        $this->assertSame(['provided' => 'modal'], $this->modalProps([$properties]));
    }

    public function test_stacked_modals_use_the_request_of_the_one_on_top()
    {
        Route::middleware([StartSession::class, Middleware::class])->group(function () {
            Route::get('items', fn () => Inertia::render('Items'));
            Route::get('items/1', fn () => Inertia::modal('Item')->baseURL('/items?tab=page'));
            Route::get('tasks/5', fn () => Inertia::modal('Task', ['tab' => fn () => request('tab')])->baseURL('/items/1?tab=item'));
        });

        $page = $this->get('/tasks/5?tab=task')->viewData('page');

        $this->assertSame('task', $page['props']['modal']['props']['tab']);
    }
}
