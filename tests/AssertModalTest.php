<?php

namespace Emargareten\InertiaModal\Tests;

use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Route;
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
}
