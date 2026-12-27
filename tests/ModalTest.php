<?php

namespace Emargareten\InertiaModal\Tests;

use Emargareten\InertiaModal\Modal;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Inertia\Inertia;
use Inertia\Middleware;
use Inertia\ProvidesInertiaProperties;
use Inertia\RenderContext;
use Inertia\Testing\AssertableInertia;
use LogicException;

class ModalTest extends TestCase
{
    private Post $post;

    protected function setUp(): void
    {
        parent::setUp();

        $this->post = Post::create(['content' => 'test content']);
    }

    /**
     * Open a modal over the home page.
     */
    private function visitModal(string $route, array $headers = []): TestResponse
    {
        return $this->get(route($route, [$this->post]), [
            'X-Inertia' => true,
            ...$headers,
        ])->assertSuccessful();
    }

    public function test_a_visit_from_a_page_renders_the_modal()
    {
        $this->visitModal('posts.show')
            ->assertHeader('X-Inertia-Modal')
            ->assertJsonPath('component', 'Posts/Show')
            ->assertJsonPath('props._modal.component', 'Posts/Show')
            ->assertJsonPath('props._modal.baseUrl', route('posts.index'))
            ->assertJsonPath('props._modal.props.post.content', $this->post->content)
            ->assertJsonMissingPath('props._modal.direct');
    }

    public function test_a_direct_visit_renders_the_modal()
    {
        $this->get(route('posts.show', [$this->post]))
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Show')
                    ->where('_modal.component', 'Posts/Show')
                    ->where('_modal.baseUrl', route('posts.index'))
                    ->where('_modal.props.post.content', $this->post->content)
                    ->where('_modal.direct', true);
            });
    }

    public function test_a_direct_visit_has_the_shared_props_and_the_metadata_of_the_modal()
    {
        Inertia::share('auth.user', fn () => ['name' => 'Taylor']);

        $page = $this->get(route('posts.features', [$this->post]))->assertSuccessful()->viewData('page');

        $this->assertSame('Taylor', $page['props']['auth']['user']['name']);
        $this->assertContains('auth', $page['sharedProps']);
        $this->assertSame(['_modal.props.stats'], $page['deferredProps']['default']);
        $this->assertSame(['_modal.props.comments'], $page['mergeProps']);
        $this->assertSame(['_modal.props.comments.id'], $page['matchPropsOn']);
    }

    public function test_the_modal_holds_the_flash_data_of_a_direct_visit()
    {
        Route::middleware([StartSession::class, Middleware::class])->get('save', function () {
            Inertia::flash('message', 'Saved');

            return redirect()->route('posts.show', [$this->post]);
        });

        $this->get('/save')->assertRedirect(route('posts.show', [$this->post]));

        $page = $this->get(route('posts.show', [$this->post]))->viewData('page');

        $this->assertSame(['message' => 'Saved'], $page['props']['_modal']['flash']);
        $this->assertArrayNotHasKey('flash', $page);

        $page = $this->get(route('posts.show', [$this->post]))->viewData('page');

        $this->assertArrayNotHasKey('flash', $page['props']['_modal']);
    }

    public function test_a_modal_that_is_the_page_behind_another_modal_answers_like_a_direct_visit()
    {
        $this->visitModal('posts.show', [
            'X-Inertia-Modal-Direct' => 'true',
        ])
            ->assertJsonPath('component', 'Posts/Show')
            ->assertJsonPath('props._modal.direct', true)
            ->assertJsonPath('props._modal.baseUrl', route('posts.index'))
            ->assertHeaderMissing('X-Inertia-Modal');
    }

    public function test_modals_use_the_inertia_settings_of_the_application()
    {
        Inertia::resolveUrlUsing(fn (Request $request) => '/prefix'.$request->getRequestUri());
        Inertia::encryptHistory();

        $url = route('posts.show', [$this->post], false).'?tab=comments';
        $direct = $this->get($url)->assertSuccessful()->viewData('page');
        $fromPage = $this->get($url, ['X-Inertia' => true])->assertSuccessful()->json();

        foreach ([$direct, $fromPage] as $page) {
            $this->assertSame("/prefix{$url}", $page['url']);
            $this->assertTrue($page['encryptHistory']);
        }
    }

    public function test_the_component_transformer_of_the_application_applies_once()
    {
        Inertia::transformComponentUsing(fn (string $component) => "Pages/{$component}");

        $this->get(route('posts.show', [$this->post]))
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Pages/Posts/Show')->where('_modal.component', 'Pages/Posts/Show');
            });

        $this->visitModal('posts.show')
            ->assertJsonPath('component', 'Pages/Posts/Show')
            ->assertJsonPath('props._modal.component', 'Pages/Posts/Show');

        $this->visitModal('posts.show', [
            'X-Inertia-Partial-Component' => 'Pages/Posts/Index',
            'X-Inertia-Partial-Data' => '_modal.props.post',
        ])->assertJsonPath('component', 'Pages/Posts/Index');
    }

    public function test_the_base_url_can_come_from_an_action()
    {
        $this->get(route('posts.show.action', [$this->post]))
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Show')
                    ->where('_modal.baseUrl', action([PostController::class, 'index']))
                    ->where('_modal.component', 'Posts/Show')
                    ->where('_modal.props.post.content', $this->post->content);
            });
    }

    public function test_the_application_can_share_a_prop_named_modal()
    {
        Inertia::share('modal', ['component' => 'Phone']);

        $this->visitModal('posts.show')
            ->assertJsonPath('props.modal', ['component' => 'Phone'])
            ->assertJsonPath('props._modal.component', 'Posts/Show');

        $this->get(route('posts.show', [$this->post]))
            ->assertModal('Posts/Show')
            ->assertInertia(fn (AssertableInertia $page) => $page->where('modal.component', 'Phone')->etc());

        $this->get('/', ['X-Inertia' => true])
            ->assertJsonPath('props.modal.component', 'Phone')
            ->assertJsonMissingPath('props._modal');
    }

    public function test_a_partial_visit_only_gets_the_props_that_it_asks_for()
    {
        $this->visitModal('posts.features', [
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Data' => '_modal.props.stats',
        ])
            ->assertJsonPath('component', 'Posts/Index')
            ->assertJsonPath('props._modal.baseUrl', route('posts.index'))
            ->assertJsonPath('props._modal.props.stats.views', 10)
            ->assertJsonMissingPath('props._modal.props.post')
            ->assertJsonMissingPath('props._modal.props.comments');
    }

    public function test_modal_requires_a_base_url()
    {
        $this->expectException(LogicException::class);
        $this->expectExceptionMessage('baseUrl(), baseRoute(), or baseAction()');

        Inertia::modal('Posts/Show')->toResponse(request());
    }

    public function test_modal_accepts_a_string_backed_enum_component()
    {
        $this->visitModal('posts.enum')
            ->assertJsonPath('props._modal.component', 'Posts/Show')
            ->assertJsonPath('props._modal.props.post.content', $this->post->content);
    }

    public function test_with_merges_props_into_existing_modal_props()
    {
        $this->visitModal('posts.with')
            ->assertJsonPath('props._modal.props.post.content', $this->post->content)
            ->assertJsonPath('props._modal.props.extra', 'merged')
            ->assertJsonPath('props._modal.props.named', 'value')
            ->assertJsonPath('props._modal.props.provided', 'Posts/Show');
    }

    public function test_the_client_is_told_to_always_close_to_the_base_url()
    {
        $partial = ['X-Inertia-Partial-Component' => 'Posts/Index', 'X-Inertia-Partial-Data' => '_modal.props.post'];

        foreach ([[], $partial] as $headers) {
            $this->visitModal('posts.force-base', $headers)
                ->assertJsonPath('props._modal.baseUrl', route('posts.index'))
                ->assertJsonPath('props._modal.forceBase', true);
        }

        $this->visitModal('posts.show')->assertJsonMissingPath('props._modal.forceBase');
    }

    public function test_props_can_come_from_a_class()
    {
        $props = new class implements ProvidesInertiaProperties
        {
            public function toInertiaProperties(RenderContext $context): iterable
            {
                return ['user' => 'Ann'];
            }
        };

        Route::get('modal', fn () => Inertia::modal('Show', $props)->with('role', 'editor')->baseUrl('/'));

        $this->get('modal', ['X-Inertia' => 'true'])
            ->assertJsonPath('props._modal.props', ['user' => 'Ann', 'role' => 'editor']);
    }

    public function test_props_in_dot_notation_are_nested()
    {
        $this->visitModal('posts.nested-dot')
            ->assertJsonPath('props._modal.props.filters.sort', 'recent')
            ->assertJsonPath('props._modal.props.filters.search', 'modal');
    }

    public function test_the_client_is_asked_to_refresh_the_page_behind_the_modal()
    {
        $this->visitModal('posts.show.refresh')->assertJsonPath('props._modal.refreshPage', true);
        $this->visitModal('posts.show')->assertJsonMissingPath('props._modal.refreshPage');
    }

    public function test_the_client_is_asked_to_show_the_base_page_behind_the_modal()
    {
        Route::middleware([StartSession::class, Middleware::class])->get('base/{refresh}', fn (string $refresh) => Inertia::modal('Posts/Show')
            ->baseRoute('posts.index')
            ->refreshPage($refresh === 'yes', base: true));

        $this->get('base/yes', ['X-Inertia' => true])
            ->assertJsonPath('props._modal.refreshPage', true)
            ->assertJsonPath('props._modal.forceBase', true);

        // The modal still closes to the base page after a part of it loaded again.
        $this->get('base/yes', [
            'X-Inertia' => true,
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Data' => '_modal.props',
        ])->assertJsonPath('props._modal.forceBase', true);

        $this->get('base/no', ['X-Inertia' => true])
            ->assertJsonMissingPath('props._modal.refreshPage')
            ->assertJsonMissingPath('props._modal.forceBase');
    }

    public function test_a_form_leads_back_to_the_modal_after_the_page_behind_it_loaded()
    {
        config(['inertia.store_previous_url' => true]);
        Route::middleware([StartSession::class, Middleware::class])->post('save', fn () => back());

        $headers = ['X-Inertia' => true, 'X-Requested-With' => 'XMLHttpRequest'];

        $this->get(route('posts.show', [$this->post]));
        $this->get(route('posts.index'), [...$headers, 'X-Inertia-Modal-Direct' => 'true'])->assertSuccessful();

        // Without a referer, Laravel uses the previous URL.
        $this->post('save', [], $headers)->assertRedirect(route('posts.show', [$this->post]));
        $this->assertTrue(config('inertia.store_previous_url'));
    }

    public function test_the_server_can_close_the_modal()
    {
        Route::middleware([StartSession::class, Middleware::class])->delete('delete', function () {
            session()->flash('status', 'Deleted');
            Inertia::flash('message', 'Deleted');

            return Modal::close('/posts');
        });
        Inertia::share('status', fn () => session('status'));

        $this->delete('delete', [], ['X-Inertia' => true, 'X-Inertia-Modal-Redirect' => route('posts.index')])
            ->assertNoContent()
            ->assertHeader('X-Inertia-Modal-Close');

        // The page that the browser loads then still has the flash data.
        $this->get(route('posts.index'), ['X-Inertia' => true])
            ->assertJsonPath('props.status', 'Deleted')
            ->assertJsonPath('flash.message', 'Deleted');
    }

    public function test_closing_without_a_modal_redirects()
    {
        Route::middleware([StartSession::class, Middleware::class])->group(function () {
            Route::delete('delete', fn () => Modal::close('/posts'));
            Route::delete('delete-and-go-back', fn () => Modal::close());
        });

        $this->delete('delete', [], ['X-Inertia' => true])->assertRedirect('/posts');
        $this->delete('delete')->assertRedirect('/posts');
        $this->delete('delete-and-go-back', [], ['Referer' => url('people')])->assertRedirect('people');
    }

    public function test_a_redirect_can_open_a_modal_directly()
    {
        Route::middleware([StartSession::class, Middleware::class])->group(function () {
            Route::post('login', fn () => redirect('welcome')->withBasePage());
            Route::get('welcome', fn () => redirect()->route('posts.show', [$this->post]));
        });

        $login = ['X-Inertia' => true, 'X-Inertia-Modal-Visit' => 'login'];

        $this->post('login', [], $login)->assertRedirect('welcome');
        $this->get('welcome', $login)->assertRedirect(route('posts.show', [$this->post]));

        // The login page may send other requests in the meantime.
        $this->visitModal('posts.show', ['X-Inertia-Modal-Visit' => 'another'])
            ->assertHeader('X-Inertia-Modal')
            ->assertJsonMissingPath('props._modal.direct');

        $this->visitModal('posts.show', $login)
            ->assertHeaderMissing('X-Inertia-Modal')
            ->assertJsonPath('props._modal.direct', true);

        // The login form may ask for only a part of a modal with the same component.
        $this->visitModal('posts.show', [
            ...$login,
            'X-Inertia-Partial-Component' => 'Posts/Show',
            'X-Inertia-Partial-Data' => '_modal.props',
        ])->assertJsonPath('props._modal.direct', true);
    }

    public function test_a_redirect_without_a_session_of_its_own_can_open_a_modal_directly()
    {
        Route::middleware([StartSession::class, Middleware::class])
            ->post('login', fn () => (new RedirectResponse(route('posts.show', [$this->post])))->withBasePage());

        $this->post('login', [], ['X-Inertia' => true, 'X-Inertia-Modal-Visit' => 'login'])->assertRedirect();
        $this->visitModal('posts.show', ['X-Inertia-Modal-Visit' => 'login'])->assertJsonPath('props._modal.direct', true);
    }

    public function test_a_redirect_can_still_use_the_old_name()
    {
        Route::middleware([StartSession::class, Middleware::class])
            ->post('login', fn () => redirect()->route('posts.show', [$this->post])->openDirectly());

        $this->post('login', [], ['X-Inertia' => true, 'X-Inertia-Modal-Visit' => 'login'])->assertRedirect();
        $this->visitModal('posts.show', ['X-Inertia-Modal-Visit' => 'login'])->assertJsonPath('props._modal.direct', true);
    }

    public function test_the_client_is_told_to_open_a_modal_directly_when_it_has_old_assets()
    {
        Route::middleware([StartSession::class, Middleware::class])
            ->post('login', fn () => redirect()->route('posts.show', [$this->post])->withBasePage());

        Inertia::version('new');

        $visit = fn (string $id) => ['X-Inertia' => true, 'X-Inertia-Version' => 'old', 'X-Inertia-Modal-Visit' => $id];

        $this->post('login', [], $visit('login'))->assertRedirect();
        $this->get(route('posts.show', [$this->post]), $visit('login'))
            ->assertConflict()
            ->assertHeader('X-Inertia-Modal-Direct');
        $this->get(route('posts.show', [$this->post]), $visit('another'))
            ->assertConflict()
            ->assertHeaderMissing('X-Inertia-Modal-Direct');
    }

    public function test_a_modal_can_have_every_type_of_prop()
    {
        Route::middleware([StartSession::class, Middleware::class])->get('types', fn () => Inertia::modal('Types', [
            'always' => Inertia::always(fn () => request('tab')),
            'once' => Inertia::once(fn () => request('tab')),
            'merged' => fn () => Inertia::merge(fn () => [request('tab')]),
            'deferred' => Inertia::defer(fn () => request('tab')),
            'items' => Inertia::scroll(fn () => new LengthAwarePaginator(['c'], 6, 2)),
        ])->baseRoute('posts.index'));

        $page = $this->get('/types?tab=notes&page=2', ['X-Inertia' => true])->assertSuccessful()->json();
        $props = $page['props']['_modal']['props'];

        $this->assertSame(['notes', 'notes', ['notes'], ['c']], [$props['always'], $props['once'], $props['merged'], $props['items']['data']]);
        $this->assertSame(['_modal.props.once'], array_keys($page['onceProps']));
        $this->assertSame(['_modal.props.deferred'], $page['deferredProps']['default']);
        $this->assertEqualsCanonicalizing(['_modal.props.merged', '_modal.props.items.data'], $page['mergeProps']);
        $this->assertSame(2, $page['scrollProps']['_modal.props.items']['currentPage']);
    }
}
