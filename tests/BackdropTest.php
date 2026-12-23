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
        $this->withServerVariables(['HTTP_X_INERTIA' => 'true']);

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
            ])->refreshBackdrop()->baseURL('/items?status=open'));

            Route::get('tasks/5', fn () => Inertia::modal('Task', ['id' => 5])->refreshBackdrop()->baseURL('/items/1'));
            Route::get('tasks/5/forced', fn () => Inertia::modal('Task', ['id' => 5])->refreshBackdrop()->baseURL('/items/1')->forceBase());
            Route::get('tasks/5/refreshed', fn () => Inertia::modal('Task', ['id' => 5])
                ->refreshBackdrop()->baseURL('/items/1')
                ->forceBase()
                ->refreshBackdrop());
        });
    }

    private function routes(callable $routes, array $middleware = [StartSession::class, Middleware::class]): void
    {
        Route::middleware($middleware)->group($routes);
    }

    /**
     * Get the page that is rendered with the modal.
     */
    private function page(TestResponse $response): array
    {
        return $response->assertSuccessful()->json();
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

    public function test_partial_visits_only_get_the_modal()
    {
        $page = $this->page($this->get('/items/1'));

        $this->assertEqualsCanonicalizing(['stats', 'modal.props.history'], $page['deferredProps']['default']);

        $this->partialVisit('/items/1', 'stats,modal.props.history')
            ->assertHeader('X-Inertia-Modal')
            ->assertJsonPath('component', 'Items')
            ->assertJsonPath('url', '/items/1')
            ->assertJsonPath('props.modal', ['component' => 'Item', 'props' => ['history' => 'history']])
            ->assertJsonMissingPath('props.stats');
    }

    public function test_partial_visits_leave_the_page_alone_with_a_refreshed_backdrop()
    {
        $this->partialVisit('/tasks/5/refreshed', 'modal,status')
            ->assertHeader('X-Inertia-Modal')
            ->assertJsonPath('props.modal.component', 'Task')
            ->assertJsonPath('props.modal.redirectURL', '/items/1')
            ->assertJsonMissingPath('props.status');
    }

    public function test_partial_visits_with_exceptions_only_get_the_modal()
    {
        foreach ([[], ['X-Inertia-Modal-Reload' => 'true']] as $headers) {
            $this->get('/items/1', [
                'X-Inertia' => true,
                'X-Inertia-Partial-Component' => 'Items',
                'X-Inertia-Partial-Except' => 'note',
                ...$headers,
            ])
                ->assertJsonPath('props.modal.component', 'Item')
                ->assertJsonMissingPath('props.status');
        }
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
        $this->routes(fn () => Route::get('empty', fn () => Inertia::modal('Item')->refreshBackdrop()->baseURL('/items?status=')));

        $this->assertSame('none', $this->page($this->get('/empty'))['props']['status']);
    }

    public function test_facades_use_the_request_and_route_of_the_page()
    {
        $this->routes(function () {
            Route::get('facade', function () {
                RequestFacade::path();

                return Inertia::modal('Item')->refreshBackdrop()->baseURL('/items?status=open');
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
            Route::get('public/1', fn () => Inertia::modal('Item')->refreshBackdrop()->baseURL('/public'));
        }, [Middleware::class]);

        $this->assertSame('Public', $this->page($this->get('/public/1'))['component']);
    }

    public function test_the_session_is_not_started_again_for_the_page()
    {
        $this->routes(function () {
            Route::get('visits', function () {
                session(['visits' => 2]);
                session()->flash('saved', 'yes');

                return Inertia::modal('Item')->refreshBackdrop()->baseURL('/items');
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
            Route::get('cookies/1', fn () => Inertia::modal('Item')->refreshBackdrop()->baseURL('/cookies'));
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

            return Inertia::modal('Item')->refreshBackdrop()->baseURL('/custom');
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
            Route::get('admin/users/1', fn () => Inertia::modal('User')->refreshBackdrop()->baseURL('/admin/users'));
            Route::get('notes/9', fn () => Inertia::modal('Note')->refreshBackdrop()->baseURL('/admin/users'));
            Route::get('notes/9/refreshed', fn () => Inertia::modal('Note')->baseURL('/items')->refreshBackdrop());
        });

        // A modal of which the application made it the base URL still shows it.
        $this->get('/admin/users/1')->assertForbidden();
        $this->assertSame(['Taylor'], $this->page($this->get('/notes/9'))['props']['users']);

        // The browser cannot ask for it from another modal.
        $this->get('/notes/9/refreshed', [
            'X-Inertia' => true,
            'X-Inertia-Modal-Redirect' => 'http://localhost/admin/users',
        ])->assertForbidden()->assertDontSee('Taylor');
    }

    public function test_the_base_url_of_a_modal_only_runs_the_global_middleware_that_cleans_up_input()
    {
        app(Kernel::class)->pushMiddleware(CountRequests::class);
        CountRequests::$count = 0;

        $this->page($this->get('/items/1'));
        $this->assertSame(1, CountRequests::$count);

        $this->routes(fn () => Route::get('items/2', fn () => Inertia::modal('Item')->baseURL('/items')->refreshBackdrop()));
        $this->get('/items/2', ['X-Inertia' => true, 'X-Inertia-Modal-Redirect' => 'http://localhost/items?status=closed'])
            ->assertJsonPath('props.status', 'closed');
        $this->assertSame(3, CountRequests::$count);
    }

    public function test_the_page_gets_the_cookie_that_bypasses_maintenance_mode()
    {
        $this->routes(function () {
            Route::get('open', fn () => Inertia::render('Open', ['open' => true]));
            Route::get('open/1', fn () => Inertia::modal('Item')->baseURL('/open')->refreshBackdrop());
        }, [EncryptCookies::class, StartSession::class, Middleware::class]);

        $cookie = MaintenanceModeBypassCookie::create('secret')->getValue();
        $this->app->maintenanceMode()->activate(['secret' => 'secret']);

        try {
            $this->call('GET', '/open/1', [], ['laravel_maintenance' => $cookie], [], [
                'HTTP_COOKIE' => 'laravel_maintenance='.rawurlencode($cookie),
                'HTTP_X_INERTIA' => 'true',
                'HTTP_X_INERTIA_MODAL_REDIRECT' => 'http://localhost/open?page=2',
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
            Route::get('cookie/1', fn () => Inertia::modal('Item')->refreshBackdrop()->baseURL('/cookie'));
        });

        $cookie = encrypt(CookieValuePrefix::create('name', app('encrypter')->getKey()).'Taylor', false);

        $this->assertSame('Taylor', $this->page($this->call('GET', '/cookie/1', [], ['name' => $cookie]))['props']['name']);
    }

    public function test_the_controller_of_the_page_is_created_with_its_own_request()
    {
        $this->routes(function () {
            Route::get('status', [StatusController::class, 'index']);
            Route::get('status/1', fn () => Inertia::modal('Item')->refreshBackdrop()->baseURL('/status?status=open'));
        });

        $this->assertSame('open', $this->page($this->get('/status/1?status=closed'))['props']['status']);
    }

    public function test_stacked_modals_on_the_same_route_keep_their_own_parameters()
    {
        $this->routes(fn () => Route::get('tasks/{task}/subtask', fn (string $task) => Inertia::modal('Task', [
            'task' => fn () => request()->route('task'),
        ])->refreshBackdrop()->baseURL($task === '3' ? '/items?status=open' : '/tasks/3/subtask')));

        $page = $this->page($this->get('/tasks/7/subtask'));

        $this->assertSame('7', $page['props']['modal']['props']['task']);
        $this->assertSame(['/items?status=open'], $page['props']['modal']['redirectStack']);
        $this->assertSame('7', Route::current()->parameter('task'));
    }

    public function test_stacked_modals_resolve_the_url_of_the_one_on_top()
    {
        $this->routes(function () {
            Route::get('posts-list', fn () => Inertia::render('Posts'));
            Route::get('inner', fn () => Inertia::modal('Inner')->refreshBackdrop()->baseURL('/posts-list'));
            Route::get('outer', fn () => Inertia::modal('Outer')->refreshBackdrop()->baseURL('/inner'));
        }, [StartSession::class, UrlResolverMiddleware::class]);

        $this->assertSame('/prefix/outer', $this->page($this->get('/outer'))['url']);
    }

    public function test_url_resolvers_see_the_route_of_the_modal()
    {
        $this->routes(fn () => Route::get('named/1', fn () => Inertia::modal('Item')->refreshBackdrop()->baseURL('/items?status=open'))->name('named'));

        Inertia::resolveUrlUsing(fn () => '/route/'.Route::currentRouteName());
        $this->assertSame('/route/named', $this->page($this->get('/named/1'))['url']);
    }

    public function test_middleware_that_the_application_bound_itself_is_kept()
    {
        $middleware = new CustomEncryptCookies(app('encrypter'));
        app()->instance(CustomEncryptCookies::class, $middleware);

        $this->routes(fn () => Route::get('custom', fn () => Inertia::render('Custom')), [CustomEncryptCookies::class, Middleware::class]);
        $this->routes(fn () => Route::get('custom/1', fn () => Inertia::modal('Item')->refreshBackdrop()->baseURL('/custom')), [EncryptCookies::class, Middleware::class]);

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
