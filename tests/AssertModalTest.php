<?php

namespace Emargareten\InertiaModal\Tests;

use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\Fluent\AssertableJson;
use Illuminate\Testing\TestResponse;
use Inertia\Inertia;
use Inertia\Middleware;
use PHPUnit\Framework\AssertionFailedError;

class AssertModalTest extends TestCase
{
    private Post $post;

    protected function setUp(): void
    {
        parent::setUp();

        $this->post = Post::create(['content' => 'test content']);
    }

    public function test_it_passes_for_a_direct_modal_visit()
    {
        $this->get(route('posts.show', [$this->post]))
            ->assertModal()
            ->assertModal('Posts/Show')
            ->assertModal('Posts/Show', route('posts.index'))
            ->assertModal(baseURL: route('posts.index'))
            ->assertSuccessful();
    }

    public function test_it_accepts_the_base_url_as_a_path()
    {
        $this->get(route('posts.show', [$this->post]))
            ->assertModal('Posts/Show', '/posts');
    }

    public function test_it_ignores_a_trailing_slash_in_the_base_url()
    {
        Route::middleware([StartSession::class, Middleware::class])
            ->get('home-modal', fn () => Inertia::modal('Posts/Show')->baseURL('http://localhost/'));

        $this->get('home-modal')->assertModal('Posts/Show', '/');
    }

    public function test_it_resolves_a_path_against_the_host_of_the_response()
    {
        $response = $this->get("http://one.test/posts/{$this->post->id}");

        $this->get('http://two.test/');

        $response->assertModal('Posts/Show', '/posts');
    }

    public function test_it_passes_for_a_modal_opened_from_a_page()
    {
        $this->get(route('posts.show', [$this->post]), ['X-Inertia' => true, 'referer' => route('home')])
            ->assertModal('Posts/Show');
    }

    public function test_it_only_checks_the_base_url_on_a_direct_visit()
    {
        $this->expectException(AssertionFailedError::class);
        $this->expectExceptionMessage('The base URL of a modal can only be checked when its URL is opened directly');

        $this->get(route('posts.show', [$this->post]), ['X-Inertia' => true, 'referer' => route('home')])
            ->assertModal('Posts/Show', route('posts.index'));
    }

    public function test_it_fails_without_a_modal()
    {
        $this->expectException(AssertionFailedError::class);
        $this->expectExceptionMessage('The response has no modal.');

        $this->get(route('posts.index'))->assertModal();
    }

    public function test_it_fails_for_a_modal_prop_without_a_component()
    {
        Route::middleware([StartSession::class, Middleware::class])
            ->get('empty-modal', fn () => Inertia::render('Posts/Index', ['_modal' => []]));

        $this->expectException(AssertionFailedError::class);
        $this->expectExceptionMessage('The response has no modal.');

        $this->get('empty-modal')->assertModal();
    }

    public function test_it_fails_for_another_component()
    {
        $this->expectException(AssertionFailedError::class);
        $this->expectExceptionMessage('Unexpected modal component.');

        $this->get(route('posts.show', [$this->post]))->assertModal('Posts/Edit');
    }

    public function test_it_fails_for_another_base_url()
    {
        $this->expectException(AssertionFailedError::class);
        $this->expectExceptionMessage('Unexpected modal base URL.');

        $this->get(route('posts.show', [$this->post]))->assertModal('Posts/Show', route('home'));
    }

    public function test_it_asserts_the_props_of_a_modal()
    {
        foreach ([[], ['X-Inertia' => true, 'referer' => route('home')]] as $headers) {
            $called = false;

            $this->get(route('posts.features', [$this->post]), $headers)
                ->assertModalProps(function (AssertableJson $props) use (&$called) {
                    $props
                        ->where('filters.search', 'modal')
                        ->has('comments', 1, fn (AssertableJson $comment) => $comment->where('body', 'First')->etc())
                        ->missing('stats');

                    $called = true;
                })
                ->assertSuccessful();

            $this->assertTrue($called);
        }
    }

    public function test_it_asserts_the_props_of_a_partial_reload()
    {
        $this->get(route('posts.features', [$this->post]), [
            'X-Inertia' => true,
            'X-Inertia-Partial-Component' => 'Home',
            'X-Inertia-Partial-Data' => '_modal.props.stats',
        ])->assertModalProps(fn (AssertableJson $props) => $props->where('stats.views', 10)->missing('comments'));
    }

    public function test_it_asserts_big_integers_in_the_props_of_a_modal()
    {
        config()->set('inertia.preserve_big_integers', true);

        Route::middleware([StartSession::class, Middleware::class])
            ->get('big', fn () => Inertia::modal('Posts/Show', ['id' => PHP_INT_MAX, 'ids' => [-PHP_INT_MAX, 1]])->baseURL('/'));

        $assertProps = fn (AssertableJson $props) => $props->where('id', PHP_INT_MAX)->where('ids', [-PHP_INT_MAX, 1]);

        $this->get('big')->assertModalProps($assertProps);

        $response = $this->get('big', ['X-Inertia' => true, 'referer' => route('home')])->assertModalProps($assertProps);

        // An application may format its JSON in another way.
        TestResponse::fromBaseResponse($response->baseResponse->setEncodingOptions(JSON_PRETTY_PRINT))
            ->assertModalProps($assertProps);
    }

    public function test_it_fails_for_another_value_of_a_prop()
    {
        $this->expectException(AssertionFailedError::class);
        $this->expectExceptionMessage('Property [post.content] does not match the expected value.');

        $this->get(route('posts.show', [$this->post]))
            ->assertModalProps(fn (AssertableJson $props) => $props->where('post.content', 'other'));
    }

    public function test_it_fails_for_the_props_of_a_page_without_a_modal()
    {
        $this->expectException(AssertionFailedError::class);
        $this->expectExceptionMessage('The response has no modal.');

        $this->get(route('posts.index'))->assertModalProps(fn (AssertableJson $props) => $props->missing('post'));
    }
}
