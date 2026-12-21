<?php

namespace Emargareten\InertiaModal\Tests;

use Illuminate\Contracts\Http\Kernel;
use Illuminate\Cookie\CookieValuePrefix;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Foundation\Http\MaintenanceModeBypassCookie;
use Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull;
use Illuminate\Http\Request;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Request as RequestFacade;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Inertia\Inertia;
use Inertia\Middleware;

class BackdropTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        app(Kernel::class)->pushMiddleware(ConvertEmptyStringsToNull::class);

        $this->routes(function () {
            Route::get('items', fn () => Inertia::render('Items', [
                'status' => request('status') ?? 'none',
                'page' => request('page'),
                'facade_status' => RequestFacade::input('status'),
                'note' => session('note'),
                'route' => Route::currentRouteName(),
                'stats' => Inertia::defer(fn () => 'stats for '.request('status')),
            ]))->name('items');

            Route::get('items/1', fn () => Inertia::modal('Item', [
                'id' => 1,
                'history' => Inertia::defer(fn () => 'history'),
            ])->baseURL('/items?status=open'));

            Route::get('tasks/5', fn () => Inertia::modal('Task', ['id' => 5])->baseURL('/items/1'));
            Route::get('tasks/5/forced', fn () => Inertia::modal('Task', ['id' => 5])->baseURL('/items/1')->forceBase());
            Route::get('tasks/5/refreshed', fn () => Inertia::modal('Task', ['id' => 5])
                ->baseURL('/items/1')
                ->forceBase()
                ->refreshBackdrop());
        });
    }

    private function routes(callable $routes, array $middleware = [StartSession::class, Middleware::class]): void
    {
        Route::middleware($middleware)->group($routes);
    }

    /**
     * Get the page that a direct visit renders.
     */
    private function page(TestResponse $response): array
    {
        return $response->assertSuccessful()->viewData('page');
    }

    private function partialVisit(string $url, string $only, array $headers = []): TestResponse
    {
        return $this->get($url, [
            'X-Inertia' => true,
            'X-Inertia-Partial-Component' => 'Items',
            'X-Inertia-Partial-Data' => $only,
            ...$headers,
        ])->assertSuccessful();
    }

    public function test_deferred_props_of_the_page_and_the_modal_load_from_the_modal_url()
    {
        $page = $this->page($this->get('/items/1'));

        $this->assertEqualsCanonicalizing(['stats', 'modal.props.history'], $page['deferredProps']['default']);

        $this->partialVisit('/items/1', 'stats,modal.props.history', [
            'X-Inertia-Modal-Backdrop' => 'http://localhost/items?status=open',
        ])
            ->assertHeader('X-Inertia-Modal')
            ->assertJsonPath('component', 'Items')
            ->assertJsonPath('url', '/items/1')
            ->assertJsonPath('props.stats', 'stats for open')
            ->assertJsonPath('props.modal.props.history', 'history')
            ->assertJsonMissingPath('props.status');
    }

    public function test_partial_reloads_use_the_page_that_is_on_the_screen()
    {
        $this->partialVisit('/items/1', 'status,page', [
            'X-Inertia-Modal-Redirect' => 'http://localhost/elsewhere',
            'X-Inertia-Modal-Backdrop' => 'http://localhost/items?status=closed&page=3',
        ])
            ->assertJsonPath('props.status', 'closed')
            ->assertJsonPath('props.page', '3');
    }

    public function test_partial_reloads_tell_the_client_which_url_the_props_are_from()
    {
        $url = 'http://localhost/items?status=closed';

        $this->partialVisit('/items/1', 'status', ['X-Inertia-Modal-Backdrop' => $url])
            ->assertHeader('X-Inertia-Modal-Backdrop', $url);

        $this->partialVisit('/items/1', 'modal.props.history', ['X-Inertia-Modal-Backdrop' => $url])
            ->assertHeaderMissing('X-Inertia-Modal-Backdrop');
    }

    public function test_opening_a_modal_can_load_props_of_the_page_on_the_screen()
    {
        $this->partialVisit('/tasks/5/forced', 'modal,status', [
            'X-Inertia-Modal-Redirect' => 'http://localhost/items?status=closed',
        ])
            ->assertJsonPath('props.status', 'closed')
            ->assertJsonPath('props.modal.component', 'Task')
            ->assertJsonPath('props.modal.redirectURL', '/items/1');
    }

    public function test_reloading_with_exceptions_includes_the_page()
    {
        $headers = [
            'X-Inertia' => true,
            'X-Inertia-Partial-Component' => 'Items',
            'X-Inertia-Modal-Backdrop' => 'http://localhost/items?status=closed',
        ];

        $this->get('/items/1', [...$headers, 'X-Inertia-Partial-Except' => 'modal'])
            ->assertJsonPath('props.status', 'closed')
            ->assertJsonMissingPath('props.modal');

        $this->get('/items/1', [...$headers, 'X-Inertia-Partial-Except' => 'note', 'X-Inertia-Modal-Reload' => 'true'])
            ->assertJsonPath('props.status', 'closed')
            ->assertJsonPath('props.modal.component', 'Item')
            ->assertJsonMissingPath('props.note');

        // Opening a modal leaves the page on the screen alone.
        $this->get('/items/1', [...$headers, 'X-Inertia-Partial-Except' => 'note'])
            ->assertJsonPath('props.modal.component', 'Item')
            ->assertJsonMissingPath('props.status');
    }

    public function test_partial_reloads_of_excluded_shared_props_still_load_them()
    {
        Inertia::share('auth', ['name' => 'Taylor', 'role' => 'admin']);

        foreach (['auth', 'auth.name'] as $excluded) {
            config()->set('inertia-modal.exclude_shared_props', [$excluded]);

            $this->partialVisit('/items/1', 'auth')->assertJsonPath('props.auth.name', 'Taylor');
            $this->partialVisit('/items/1', 'auth.name')->assertJsonPath('props.auth.name', 'Taylor');
        }

        $this->partialVisit('/items/1', 'auth.role')
            ->assertJsonPath('props.auth.role', 'admin')
            ->assertHeaderMissing('X-Inertia-Modal-Backdrop');
    }

    public function test_partial_reloads_of_nested_props_are_told_apart_from_shared_ones()
    {
        Inertia::share('filters.global', 'shared');

        $this->routes(function () {
            Route::get('filters', fn () => Inertia::render('Items', ['filters.search' => 'page']));
            Route::get('filters/1', fn () => Inertia::modal('Item')->baseURL('/filters'));
        });

        $this->partialVisit('/filters/1', 'filters.search')->assertJsonPath('props.filters', ['search' => 'page']);
        $this->partialVisit('/filters/1', 'filters')
            ->assertJsonPath('props.filters', ['global' => 'shared', 'search' => 'page']);
        $this->partialVisit('/filters/1', 'filters.global')
            ->assertJsonPath('props.filters', ['global' => 'shared'])
            ->assertHeaderMissing('X-Inertia-Modal-Backdrop');
    }

    public function test_partial_reloads_of_props_that_a_shared_closure_has_come_from_the_page()
    {
        Inertia::share('filters', fn () => ['global' => 'shared']);

        $this->routes(function () {
            Route::get('filters', fn () => Inertia::render('Items', ['filters.search' => 'page']));
            Route::get('filters/1', fn () => Inertia::modal('Item')->baseURL('/filters'));
        });

        $this->partialVisit('/filters/1', 'filters.search')->assertJsonPath('props.filters', ['search' => 'page']);
        $this->partialVisit('/filters/1', 'filters')
            ->assertJsonPath('props.filters', ['global' => 'shared', 'search' => 'page']);
    }

    public function test_props_of_the_page_and_the_modal_keep_the_component_of_the_modal()
    {
        $this->partialVisit('/items/1', 'stats,modal.props.history')
            ->assertJsonPath('props.modal', ['component' => 'Item', 'props' => ['history' => 'history']]);

        $this->partialVisit('/items/1', 'stats')->assertJsonMissingPath('props.modal');
    }

    public function test_only_props_of_the_page_are_marked_as_a_modal_response()
    {
        $this->routes(function () {
            Route::get('html', fn () => '<p>Maintenance</p>');
            Route::get('html/1', fn () => Inertia::modal('Item')->baseURL('/html'));
        });

        $this->partialVisit('/html/1', 'stats')
            ->assertContent('<p>Maintenance</p>')
            ->assertHeaderMissing('X-Inertia-Modal')
            ->assertHeaderMissing('X-Inertia-Modal-Backdrop');
    }

    public function test_a_modal_can_have_another_modal_as_its_base()
    {
        $page = $this->page($this->get('/tasks/5'));

        $this->assertSame('/tasks/5', $page['url']);
        $this->assertSame('Items', $page['component']);
        $this->assertSame('open', $page['props']['status']);
        $this->assertSame('Task', $page['props']['modal']['component']);
        $this->assertSame(5, $page['props']['modal']['props']['id']);
        $this->assertSame('/items/1', $page['props']['modal']['redirectURL']);
        $this->assertSame(['/items?status=open'], $page['props']['modal']['redirectStack']);
    }

    public function test_a_refreshed_backdrop_can_be_another_modal()
    {
        $this->get('/tasks/5/refreshed', ['X-Inertia' => true, 'referer' => 'http://localhost/'])
            ->assertJsonPath('component', 'Items')
            ->assertJsonPath('props.modal.component', 'Task')
            ->assertJsonPath('props.modal.redirectStack', ['/items?status=open']);
    }

    public function test_a_modal_that_another_modal_always_closes_to_closes_to_its_own_base()
    {
        $headers = ['X-Inertia' => true, 'X-Inertia-Modal-Redirect' => 'http://localhost/'];

        $this->get('/tasks/5/forced', $headers)->assertJsonPath('props.modal.redirectURL', '/items/1');

        $this->get('/items/1', [
            'X-Inertia' => true,
            'X-Inertia-Modal-Close' => 'true',
            'X-Inertia-Modal-Redirect' => 'http://localhost/items/1',
            'referer' => 'http://localhost/tasks/5/forced',
        ])->assertJsonPath('props.modal.redirectURL', '/items?status=open');
    }

    public function test_the_page_only_gets_the_query_string_of_its_own_url()
    {
        $page = $this->page($this->get('/items/1?status=closed&page=2'));

        $this->assertSame('open', $page['props']['status']);
        $this->assertNull($page['props']['page']);
    }

    public function test_empty_query_parameters_of_the_page_become_null()
    {
        $this->routes(fn () => Route::get('empty', fn () => Inertia::modal('Item')->baseURL('/items?status=')));

        $this->assertSame('none', $this->page($this->get('/empty'))['props']['status']);
    }

    public function test_facades_use_the_request_and_route_of_the_page()
    {
        $this->routes(function () {
            Route::get('facade', function () {
                RequestFacade::path();

                return Inertia::modal('Item')->baseURL('/items?status=open');
            });
        });

        $props = $this->page($this->get('/facade'))['props'];

        $this->assertSame('open', $props['facade_status']);
        $this->assertSame('items', $props['route']);
        $this->assertSame('facade', RequestFacade::path());
    }

    public function test_a_modal_can_be_opened_directly_without_a_session()
    {
        $this->routes(function () {
            Route::get('public', fn () => Inertia::render('Public'));
            Route::get('public/1', fn () => Inertia::modal('Item')->baseURL('/public'));
        }, [Middleware::class]);

        $this->assertSame('Public', $this->page($this->get('/public/1'))['component']);
    }

    public function test_the_session_is_not_started_again_for_the_page()
    {
        $this->routes(function () {
            Route::get('visits', function () {
                session(['visits' => 2]);
                session()->flash('saved', 'yes');

                return Inertia::modal('Item')->baseURL('/items');
            });
            Route::get('session', fn () => ['visits' => session('visits'), 'saved' => session('saved'), 'note' => session('note')]);
            Route::get('flash', function () {
                session(['visits' => 1]);
                session()->flash('note', 'hello');
            });
        });

        $this->get('/flash');

        // Data that was flashed for this request reaches the page, and nothing else is lost.
        $this->assertSame('hello', $this->page($this->get('/visits'))['props']['note']);
        $this->get('/session')->assertExactJson(['visits' => 2, 'saved' => 'yes', 'note' => null]);
        $this->get('/session')->assertExactJson(['visits' => 2, 'saved' => null, 'note' => null]);
    }

    public function test_cookies_of_the_page_are_encrypted_once()
    {
        $this->routes(function () {
            Route::get('cookies', fn (Request $request) => Inertia::render('Cookies', ['last' => $request->cookie('last')])
                ->toResponse($request)
                ->withCookie(cookie('last', 'value')));
            Route::get('cookies/1', fn () => Inertia::modal('Item')->baseURL('/cookies'));
        }, [EncryptCookies::class, StartSession::class, Middleware::class]);

        $cookie = $this->get('/cookies/1')->headers->getCookies()[0];
        $this->assertSame('last', $cookie->getName());

        $response = $this->call('GET', '/cookies', [], ['last' => $cookie->getValue()]);
        $this->assertSame('value', $this->page($response)['props']['last']);
    }

    public function test_the_page_can_use_other_session_and_cookie_middleware()
    {
        $this->routes(fn () => Route::get('custom', fn (Request $request) => Inertia::render('Custom', [
            'name' => $request->cookie('name'),
            'visits' => session('visits'),
        ])), [CustomEncryptCookies::class, CustomStartSession::class, Middleware::class]);

        $this->routes(fn () => Route::get('custom/1', function () {
            session(['visits' => 2]);

            return Inertia::modal('Item')->baseURL('/custom');
        }), [EncryptCookies::class, StartSession::class, Middleware::class]);

        $cookie = encrypt(CookieValuePrefix::create('name', app('encrypter')->getKey()).'Taylor', false);
        $props = $this->page($this->call('GET', '/custom/1', [], ['name' => $cookie]))['props'];

        $this->assertSame('Taylor', $props['name']);
        $this->assertSame(2, $props['visits']);
    }

    public function test_the_page_runs_the_global_middleware_of_the_application()
    {
        app(Kernel::class)->pushMiddleware(AdminOnly::class);

        $this->routes(function () {
            Route::get('admin/users', fn () => Inertia::render('Users', ['users' => ['Taylor']]));
            Route::get('admin/users/1', fn () => Inertia::modal('User')->baseURL('/admin/users'));
            Route::get('notes/9', fn () => Inertia::modal('Note')->baseURL('/admin/users'));
        });

        // A modal of which the application made it the base URL still shows it.
        $this->get('/admin/users/1')->assertForbidden();
        $this->assertSame(['Taylor'], $this->page($this->get('/notes/9'))['props']['users']);

        // The browser cannot ask for it from another modal.
        $this->get('/items/1', [
            'X-Inertia' => true,
            'X-Inertia-Partial-Component' => 'Users',
            'X-Inertia-Partial-Data' => 'users',
            'X-Inertia-Modal-Backdrop' => 'http://localhost/admin/users',
        ])->assertForbidden()->assertDontSee('Taylor');
    }

    public function test_the_base_url_of_a_modal_only_runs_the_global_middleware_that_cleans_up_input()
    {
        app(Kernel::class)->pushMiddleware(CountRequests::class);
        CountRequests::$count = 0;

        $this->page($this->get('/items/1'));
        $this->assertSame(1, CountRequests::$count);

        $this->partialVisit('/items/1', 'status', ['X-Inertia-Modal-Backdrop' => 'http://localhost/items?status=closed'])
            ->assertJsonPath('props.status', 'closed');
        $this->assertSame(3, CountRequests::$count);
    }

    public function test_the_page_gets_the_cookie_that_bypasses_maintenance_mode()
    {
        $this->routes(function () {
            Route::get('open', fn () => Inertia::render('Open', ['open' => true]));
            Route::get('open/1', fn () => Inertia::modal('Item')->baseURL('/open'));
        }, [EncryptCookies::class, StartSession::class, Middleware::class]);

        $cookie = MaintenanceModeBypassCookie::create('secret')->getValue();
        $this->app->maintenanceMode()->activate(['secret' => 'secret']);

        try {
            $this->call('GET', '/open/1', [], ['laravel_maintenance' => $cookie], [], [
                'HTTP_COOKIE' => 'laravel_maintenance='.rawurlencode($cookie),
                'HTTP_X_INERTIA' => 'true',
                'HTTP_X_INERTIA_PARTIAL_COMPONENT' => 'Open',
                'HTTP_X_INERTIA_PARTIAL_DATA' => 'open',
                'HTTP_X_INERTIA_MODAL_BACKDROP' => 'http://localhost/open?page=2',
            ])->assertOk()->assertJsonPath('props.open', true);
        } finally {
            $this->app->maintenanceMode()->deactivate();
        }
    }

    public function test_the_session_and_cookies_are_prepared_once_by_global_middleware()
    {
        app(Kernel::class)->pushMiddleware(EncryptCookies::class);

        $this->routes(function () {
            Route::get('cookie', fn (Request $request) => Inertia::render('Cookie', ['name' => $request->cookie('name')]));
            Route::get('cookie/1', fn () => Inertia::modal('Item')->baseURL('/cookie'));
        });

        $cookie = encrypt(CookieValuePrefix::create('name', app('encrypter')->getKey()).'Taylor', false);

        $this->assertSame('Taylor', $this->page($this->call('GET', '/cookie/1', [], ['name' => $cookie]))['props']['name']);
    }

    public function test_the_controller_of_the_page_is_created_with_its_own_request()
    {
        $this->routes(function () {
            Route::get('status', [StatusController::class, 'index']);
            Route::get('status/1', fn () => Inertia::modal('Item')->baseURL('/status?status=open'));
        });

        $this->assertSame('open', $this->page($this->get('/status/1?status=closed'))['props']['status']);
    }

    public function test_stacked_modals_on_the_same_route_keep_their_own_parameters()
    {
        $this->routes(fn () => Route::get('tasks/{task}/subtask', fn (string $task) => Inertia::modal('Task', [
            'task' => fn () => request()->route('task'),
        ])->baseURL($task === '3' ? '/items?status=open' : '/tasks/3/subtask')));

        $page = $this->page($this->get('/tasks/7/subtask'));

        $this->assertSame('7', $page['props']['modal']['props']['task']);
        $this->assertSame(['/items?status=open'], $page['props']['modal']['redirectStack']);
        $this->assertSame('7', Route::current()->parameter('task'));
    }

    public function test_stacked_modals_resolve_the_url_of_the_one_on_top()
    {
        $this->routes(function () {
            Route::get('posts-list', fn () => Inertia::render('Posts'));
            Route::get('inner', fn () => Inertia::modal('Inner')->baseURL('/posts-list'));
            Route::get('outer', fn () => Inertia::modal('Outer')->baseURL('/inner'));
        }, [StartSession::class, UrlResolverMiddleware::class]);

        $this->assertSame('/prefix/outer', $this->page($this->get('/outer'))['url']);
    }

    public function test_url_resolvers_see_the_route_of_the_modal()
    {
        $this->routes(fn () => Route::get('named/1', fn () => Inertia::modal('Item')->baseURL('/items?status=open'))->name('named'));

        Inertia::resolveUrlUsing(fn () => '/route/'.Route::currentRouteName());
        $this->assertSame('/route/named', $this->page($this->get('/named/1'))['url']);
    }

    public function test_middleware_that_the_application_bound_itself_is_kept()
    {
        $middleware = new CustomEncryptCookies(app('encrypter'));
        app()->instance(CustomEncryptCookies::class, $middleware);

        $this->routes(fn () => Route::get('custom', fn () => Inertia::render('Custom')), [CustomEncryptCookies::class, Middleware::class]);
        $this->routes(fn () => Route::get('custom/1', fn () => Inertia::modal('Item')->baseURL('/custom')), [EncryptCookies::class, Middleware::class]);

        $this->page($this->get('/custom/1'));

        $this->assertSame($middleware, app(CustomEncryptCookies::class));
    }

    public function test_url_resolvers_see_the_request_of_the_modal()
    {
        Inertia::resolveUrlUsing(fn () => '/helper/'.request()->path());
        $this->assertSame('/helper/items/1', $this->page($this->get('/items/1'))['url']);

        Inertia::resolveUrlUsing(fn (Request $current) => '/parameter/'.$current->path());
        $this->assertSame('/parameter/items/1', $this->page($this->get('/items/1'))['url']);
    }
}
