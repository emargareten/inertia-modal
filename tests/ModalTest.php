<?php

namespace Emargareten\InertiaModal\Tests;

use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\MessageBag;
use Illuminate\Support\ViewErrorBag;
use Illuminate\Testing\TestResponse;
use Inertia\Inertia;
use Inertia\Middleware;
use Inertia\Testing\AssertableInertia;
use JsonSerializable;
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
            'referer' => route('home'),
            ...$headers,
        ])->assertSuccessful();
    }

    private function withValidationErrors(): static
    {
        return $this->withSession(['errors' => (new ViewErrorBag)->put('default', new MessageBag([
            'title' => ['The title field is required.'],
        ]))]);
    }

    public function test_modal_can_be_rendered_from_inertia_visit()
    {
        $this->visitModal('posts.show')
            ->assertJsonPath('props._modal.redirectURL', route('home'))
            ->assertJsonPath('props._modal.component', 'Posts/Show')
            ->assertJsonPath('props._modal.props.post.content', $this->post->content);
    }

    public function test_modal_can_be_rendered_from_non_inertia_visit()
    {
        $this->get(route('posts.show', [$this->post]))
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Show')
                    ->where('_modal.redirectURL', route('posts.index'))
                    ->where('_modal.component', 'Posts/Show')
                    ->where('_modal.props.post.content', $this->post->content);
            });
    }

    public function test_a_direct_visit_only_renders_the_modal()
    {
        Route::get('failing', fn () => $this->fail('The page behind the modal should not be rendered.'));
        Route::get('failing/1', fn () => Inertia::modal('Posts/Show')->baseURL('/failing')->refreshBackdrop());

        $this->get('/failing/1')
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Show')
                    ->where('_modal.component', 'Posts/Show')
                    ->where('_modal.redirectURL', '/failing')
                    ->where('_modal.direct', true);
            });

        $this->visitModal('posts.show')->assertJsonMissingPath('props._modal.direct');
    }

    public function test_a_direct_visit_has_the_shared_props_and_the_metadata_of_the_modal()
    {
        Inertia::share('auth.user', fn () => ['name' => 'Taylor']);

        $page = $this->get(route('posts.features', [$this->post]))->assertSuccessful()->viewData('page');

        $this->assertSame('Taylor', $page['props']['auth']['user']['name']);
        $this->assertContains('auth', $page['sharedProps']);
        $this->assertSame(['_modal.props.stats'], $page['deferredProps']['default']);
        $this->assertSame(['_modal.props.comments'], $page['mergeProps']);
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
            'referer' => route('posts.features', [$this->post]),
        ])
            ->assertJsonPath('component', 'Posts/Show')
            ->assertJsonPath('props._modal.direct', true)
            ->assertJsonPath('props._modal.redirectURL', route('posts.index'))
            ->assertHeaderMissing('X-Inertia-Modal');
    }

    public function test_direct_modal_visit_preserves_the_modal_url()
    {
        $this->get(route('posts.show', [$this->post], false).'?tab=comments')
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Show')
                    ->url(route('posts.show', [$this->post], false).'?tab=comments')
                    ->where('_modal.redirectURL', route('posts.index'))
                    ->where('_modal.component', 'Posts/Show')
                    ->where('_modal.props.post.content', $this->post->content);
            });
    }

    public function test_direct_modal_visit_resolves_the_modal_url_with_a_custom_url_resolver()
    {
        Inertia::resolveUrlUsing(fn (Request $request) => '/prefix'.$request->getRequestUri());

        $this->get(route('posts.show', [$this->post], false).'?tab=comments')
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Show')
                    ->url("/prefix/posts/{$this->post->id}?tab=comments");
            });
    }

    public function test_direct_modal_visit_resolves_the_modal_url_with_the_url_resolver_of_a_middleware()
    {
        $this->get(route('posts.show.url-resolver', [$this->post]))
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Show')
                    ->url("/prefix/posts/{$this->post->id}/url-resolver");
            });
    }

    public function test_direct_modal_visit_uses_inertia_component_transformer()
    {
        Inertia::transformComponentUsing(fn (string $component) => "Pages/{$component}");

        $this->get(route('posts.show', [$this->post]))
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Pages/Posts/Show')
                    ->where('_modal.redirectURL', route('posts.index'))
                    ->where('_modal.component', 'Pages/Posts/Show')
                    ->where('_modal.props.post.content', $this->post->content);
            });
    }

    public function test_direct_modal_visit_can_use_a_base_action()
    {
        $this->get(route('posts.show.action', [$this->post]))
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Show')
                    ->where('_modal.redirectURL', action([PostController::class, 'index']))
                    ->where('_modal.component', 'Posts/Show')
                    ->where('_modal.props.post.content', $this->post->content);
            });
    }

    public function test_modal_inertia_visit_resolves_shared_props()
    {
        Inertia::share('auth.user', fn () => ['name' => 'Taylor']);

        $this->visitModal('posts.show')
            ->assertJsonPath('props.auth.user.name', 'Taylor')
            ->assertJsonPath('sharedProps.0', 'auth');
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

    public function test_modals_leave_out_props_that_are_shared_once_and_already_in_the_browser()
    {
        $resolved = 0;

        Inertia::shareOnce('countries', function () use (&$resolved) {
            $resolved++;

            return ['Italy'];
        });

        $this->visitModal('posts.show')->assertJsonPath('props.countries', ['Italy']);

        foreach (['posts.show', 'posts.show.refresh'] as $route) {
            $this->visitModal($route, ['X-Inertia-Except-Once-Props' => 'countries'])
                ->assertJsonMissingPath('props.countries')
                ->assertJsonPath('onceProps.countries.prop', 'countries');
        }

        $this->assertSame(1, $resolved);
    }

    public function test_modal_inertia_visit_uses_inertia_v3_prop_metadata()
    {
        $this->visitModal('posts.features')
            ->assertJsonPath('props._modal.component', 'Posts/Features')
            ->assertJsonPath('props._modal.props.comments.0.body', 'First')
            ->assertJsonPath('props._modal.props.filters.search', 'modal')
            ->assertJsonMissingPath('props._modal.props.stats')
            ->assertJsonPath('deferredProps.default.0', '_modal.props.stats')
            ->assertJsonPath('mergeProps.0', '_modal.props.comments')
            ->assertJsonPath('matchPropsOn.0', '_modal.props.comments.id');
    }

    public function test_modal_props_can_be_resolved_during_partial_requests()
    {
        $this->visitModal('posts.features', [
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Data' => '_modal.props.stats',
        ])
            ->assertJsonPath('component', 'Posts/Index')
            ->assertJsonPath('props._modal.props.stats.views', 10)
            ->assertJsonMissingPath('props._modal.props.post')
            ->assertJsonMissingPath('props._modal.props.comments');
    }

    public function test_modal_component_uses_inertia_component_transformer()
    {
        Inertia::transformComponentUsing(fn (string $component) => "Pages/{$component}");

        $this->visitModal('posts.show')
            ->assertJsonPath('component', 'Pages/Posts/Show')
            ->assertJsonPath('props._modal.component', 'Pages/Posts/Show');
    }

    public function test_transformed_modal_props_can_be_resolved_during_partial_requests()
    {
        Inertia::transformComponentUsing(fn (string $component) => "Pages/{$component}");

        $this->visitModal('posts.features', [
            'X-Inertia-Partial-Component' => 'Pages/Posts/Index',
            'X-Inertia-Partial-Data' => '_modal.props.stats',
        ])
            ->assertJsonPath('component', 'Pages/Posts/Index')
            ->assertJsonPath('props._modal.props.stats.views', 10)
            ->assertJsonMissingPath('props._modal.props.post')
            ->assertJsonMissingPath('props._modal.props.comments');
    }

    public function test_modal_requires_a_backdrop_url()
    {
        $this->expectException(LogicException::class);
        $this->expectExceptionMessage('baseURL(), baseRoute(), or baseAction()');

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

    public function test_force_base_ignores_redirect_header_and_uses_base_url()
    {
        $this->visitModal('posts.force-base')
            ->assertJsonPath('props._modal.redirectURL', route('posts.index'))
            ->assertJsonPath('props._modal.forceBase', true);

        $this->visitModal('posts.show')->assertJsonMissingPath('props._modal.forceBase');
    }

    public function test_dot_notation_props_are_unpacked_on_direct_visit()
    {
        $this->get(route('posts.features', [$this->post]))
            ->assertSuccessful()
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Posts/Features')
                    ->where('_modal.props.filters.search', 'modal');
            });
    }

    public function test_dot_notation_props_preserve_existing_intermediate_values()
    {
        $this->visitModal('posts.nested-dot')
            ->assertJsonPath('props._modal.props.filters.sort', 'recent')
            ->assertJsonPath('props._modal.props.filters.search', 'modal');
    }

    public function test_modal_navigation_generates_a_new_key()
    {
        $key = $this->visitModal('posts.show', [
            'X-Inertia-Modal-Key' => 'previous-modal-key',
        ])
            ->json('props._modal.key');

        $this->assertNotSame('previous-modal-key', $key);
    }

    public function test_full_modal_partial_generates_a_new_key()
    {
        $key = $this->visitModal('posts.show', [
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Data' => '_modal',
            'X-Inertia-Modal-Key' => 'previous-modal-key',
        ])
            ->json('props._modal.key');

        $this->assertNotSame('previous-modal-key', $key);
    }

    public function test_modal_reload_preserves_the_key()
    {
        $headers = ['X-Inertia-Modal-Key' => 'kept-key', 'X-Inertia-Modal-Reload' => 'true'];

        $this->visitModal('posts.show', $headers)->assertJsonPath('props._modal.key', 'kept-key');

        $this->visitModal('posts.show', [
            ...$headers,
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Data' => '_modal',
        ])->assertJsonPath('props._modal.key', 'kept-key');
    }

    public function test_partial_modal_reload_preserves_the_key()
    {
        $this->visitModal('posts.features', [
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Data' => '_modal.key',
            'X-Inertia-Modal-Key' => 'kept-key',
        ])
            ->assertJsonPath('props._modal.key', 'kept-key');
    }

    public function test_partial_modal_except_reload_preserves_the_key()
    {
        $this->visitModal('posts.features', [
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Except' => '_modal.props.comments',
            'X-Inertia-Modal-Key' => 'kept-key',
        ])
            ->assertJsonPath('props._modal.key', 'kept-key')
            ->assertJsonMissingPath('props._modal.props.comments');
    }

    public function test_partial_visit_to_another_modal_generates_a_new_key()
    {
        $headers = [
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Except' => '_modal.props.comments',
            'X-Inertia-Modal-Key' => 'previous-modal-key',
        ];

        $this->visitModal('posts.features', [...$headers, 'X-Inertia-Modal-URL' => route('posts.show', [$this->post])])
            ->assertJsonPath('props._modal.key', fn (string $key) => $key !== 'previous-modal-key');

        $this->visitModal('posts.features', [...$headers, 'X-Inertia-Modal-URL' => route('posts.features', [$this->post]).'?tab=comments'])
            ->assertJsonPath('props._modal.key', 'previous-modal-key');
    }

    public function test_modal_validation_response_preserves_the_key()
    {
        $this->withValidationErrors()
            ->visitModal('posts.show', ['X-Inertia-Modal-Key' => 'kept-key'])
            ->assertJsonPath('props._modal.key', 'kept-key')
            ->assertJsonPath('props.errors.title', 'The title field is required.');
    }

    public function test_modal_validation_response_without_key_generates_a_key()
    {
        $key = $this->withValidationErrors()
            ->visitModal('posts.show')
            ->assertJsonPath('props.errors.title', 'The title field is required.')
            ->json('props._modal.key');

        $this->assertIsString($key);
        $this->assertNotSame('', $key);
    }

    public function test_modal_props_are_serialized_once()
    {
        $counter = new class implements JsonSerializable
        {
            public int $count = 0;

            public function jsonSerialize(): int
            {
                return ++$this->count;
            }
        };

        Route::get('counter', fn () => Inertia::modal('Counter', ['count' => $counter])->baseURL('/'));

        $this->get('counter', ['X-Inertia' => true])->assertJsonPath('props._modal.props.count', 1);
        $this->assertSame(1, $counter->count);
    }

    public function test_empty_objects_stay_objects_in_modal_responses()
    {
        $this->assertStringContainsString('"errors":{}', $this->visitModal('posts.show')->getContent());
    }

    public function test_partial_modal_response_preserves_history_encryption()
    {
        Inertia::encryptHistory();

        $this->visitModal('posts.features', [
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Data' => '_modal.props.stats',
        ])
            ->assertJsonPath('encryptHistory', true);
    }

    public function test_partial_modal_response_uses_custom_url_resolver()
    {
        Inertia::resolveUrlUsing(fn () => '/resolved-url');

        $this->visitModal('posts.features', [
            'X-Inertia-Partial-Component' => 'Posts/Index',
            'X-Inertia-Partial-Data' => '_modal.props.stats',
        ])
            ->assertJsonPath('url', '/resolved-url');
    }

    public function test_modal_opened_from_another_modal_closes_to_the_page_beneath_by_default()
    {
        $list = route('posts.index', ['status' => 'open']);

        $this->visitModal('posts.features', [
            'X-Inertia-Modal-Redirect' => $list,
            'referer' => route('posts.show', [$this->post]),
        ])
            ->assertJsonPath('props._modal.redirectURL', $list)
            ->assertJsonMissingPath('props._modal.redirectStack');
    }

    public function test_stacked_modal_closes_to_the_previous_modal_and_then_to_its_page()
    {
        $list = route('posts.index', ['status' => 'open', 'page' => 2]);
        $first = route('posts.show', [$this->post]);

        $this->visitModal('posts.features', [
            'X-Inertia-Modal-Redirect' => $first,
            'X-Inertia-Modal-Redirect-Stack' => json_encode([$list]),
        ])
            ->assertJsonPath('props._modal.redirectURL', $first)
            ->assertJsonPath('props._modal.redirectStack', [$list]);

        $this->visitModal('posts.show', [
            'X-Inertia-Modal-Close' => 'true',
            'X-Inertia-Modal-Redirect' => $list,
        ])
            ->assertJsonPath('props._modal.component', 'Posts/Show')
            ->assertJsonPath('props._modal.redirectURL', $list)
            ->assertJsonMissingPath('props._modal.redirectStack');

        $this->get($list, ['X-Inertia' => true])
            ->assertSuccessful()
            ->assertJsonPath('component', 'Posts/Index')
            ->assertJsonMissingPath('props._modal');
    }

    public function test_force_base_ignores_the_redirect_stack()
    {
        $this->visitModal('posts.force-base', [
            'X-Inertia-Modal-Redirect' => route('posts.show', [$this->post]),
            'X-Inertia-Modal-Redirect-Stack' => json_encode([route('home')]),
        ])
            ->assertJsonPath('props._modal.redirectURL', route('posts.index'))
            ->assertJsonMissingPath('props._modal.redirectStack');
    }

    public function test_a_modal_that_another_modal_always_closes_to_closes_to_its_own_base()
    {
        $this->visitModal('posts.show', [
            'X-Inertia-Modal-Close' => 'true',
            'X-Inertia-Modal-Redirect' => route('posts.show', [$this->post]),
            'referer' => route('posts.force-base', [$this->post]),
        ])->assertJsonPath('props._modal.redirectURL', route('posts.index'));
    }

    public function test_the_client_is_asked_to_refresh_the_page_behind_a_new_modal()
    {
        $this->visitModal('posts.show.refresh')
            ->assertHeader('X-Inertia-Modal')
            ->assertJsonPath('component', 'Posts/Show')
            ->assertJsonPath('props._modal.redirectURL', route('home'))
            ->assertJsonPath('props._modal.refreshBackdrop', true);

        $this->visitModal('posts.show')->assertJsonMissingPath('props._modal.refreshBackdrop');
    }

    public function test_the_page_behind_a_modal_that_is_already_open_is_not_refreshed()
    {
        $current = ['X-Inertia-Modal-Key' => 'current-key'];

        $this->visitModal('posts.show.refresh', [...$current, 'X-Inertia-Modal-Reload' => 'true'])
            ->assertJsonPath('props._modal.key', 'current-key')
            ->assertJsonMissingPath('props._modal.refreshBackdrop');

        $this->visitModal('posts.show.refresh', [
            'X-Inertia-Partial-Component' => 'Home',
            'X-Inertia-Partial-Data' => '_modal',
        ])->assertJsonMissingPath('props._modal.refreshBackdrop');

        $this->withValidationErrors()
            ->visitModal('posts.show.refresh', $current)
            ->assertJsonPath('props._modal.key', 'current-key')
            ->assertJsonMissingPath('props._modal.refreshBackdrop');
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
