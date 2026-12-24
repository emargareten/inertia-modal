<?php

namespace Emargareten\InertiaModal\Testing;

use Illuminate\Routing\UrlGenerator;
use Illuminate\Testing\TestResponse;
use Inertia\Support\Header;
use Inertia\Testing\AssertableInertia;
use PHPUnit\Framework\Assert as PHPUnit;

/**
 * @internal
 */
class ModalAssertions
{
    /**
     * Assert that the response shows a modal, optionally with the given component and
     * base URL.
     */
    public static function assertShowsModal(TestResponse $response, ?string $component = null, ?string $baseURL = null): void
    {
        // Inertia's own assertions only read the page of a full page load, while a modal
        // opened from a page comes as JSON.
        $isDirectVisit = ! $response->baseResponse->headers->has(Header::INERTIA);

        $modal = $isDirectVisit
            ? AssertableInertia::fromTestResponse($response)->toArray()['props']['_modal'] ?? null
            : $response->json('props._modal');

        // The client only shows a modal that has a component.
        PHPUnit::assertTrue(is_array($modal) && isset($modal['component']), 'The response has no modal.');

        if ($component !== null) {
            PHPUnit::assertSame($component, $modal['component'], 'Unexpected modal component.');
        }

        if ($baseURL !== null) {
            // A modal opened from a page closes to that page, and its response doesn't
            // include the base URL. On a direct visit, the modal closes to its base URL.
            if (! $isDirectVisit) {
                PHPUnit::fail('The base URL of a modal can only be checked when its URL is opened directly, without the X-Inertia header.');
            }

            $urls = self::urlGenerator($response);
            $actual = isset($modal['redirectURL']) ? self::normalizeURL($urls, $modal['redirectURL']) : null;

            PHPUnit::assertSame(self::normalizeURL($urls, $baseURL), $actual, 'Unexpected modal base URL.');
        }
    }

    /**
     * Get a URL generator for the request of the response. A test may make other requests,
     * to other hosts, before it checks the response.
     */
    private static function urlGenerator(TestResponse $response): UrlGenerator
    {
        $urls = clone app(UrlGenerator::class);

        if ($response->baseRequest) {
            $urls->setRequest($response->baseRequest);
        }

        return $urls;
    }

    /**
     * Make a URL or a path absolute, without a trailing slash, so that `/` and
     * `http://localhost/` are the same URL.
     */
    private static function normalizeURL(UrlGenerator $urls, string $url): string
    {
        [$path, $query] = array_pad(explode('?', $urls->to($url), 2), 2, null);

        return rtrim($path, '/').($query === null ? '' : "?{$query}");
    }
}
