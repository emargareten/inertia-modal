<?php

namespace Emargareten\InertiaModal;

use Illuminate\Http\Request;

/**
 * The URLs to go to when the requested modal and the modals beneath it close, as sent
 * by the client. The last one is the page beneath every modal.
 */
class RedirectStack
{
    public function __construct(protected Request $request) {}

    /**
     * Get the close URLs of the requested modal and the ones beneath it, nearest first.
     *
     * A modal may be reached without closing the modals above it, such as through a
     * link or a redirect after a form submission. Its own URL is then among the URLs
     * of the client, and only the ones beneath it are left to close to. There are none
     * when the modal is also the page beneath every other modal.
     *
     * @return list<string>
     */
    public function urls(): array
    {
        $urls = $this->clientURLs();

        foreach ($urls as $index => $url) {
            $isPage = $index === count($urls) - 1;

            if ($this->isRequestedModal($url, exactly: $isPage || $this->isPlacedByClient())) {
                return array_slice($urls, $index + 1);
            }

            // The client already knows where this modal closes to, even when it is
            // also further down the stack.
            if ($this->isPlacedByClient()) {
                break;
            }
        }

        return $urls;
    }

    /**
     * @return list<string>
     */
    protected function clientURLs(): array
    {
        $url = $this->request->header('X-Inertia-Modal-Redirect');

        if (! $url) {
            return [];
        }

        $stack = json_decode((string) $this->request->header('X-Inertia-Modal-Redirect-Stack'), true);

        return array_values(array_filter(
            [$url, ...array_values(is_array($stack) ? $stack : [])],
            fn (mixed $url) => is_string($url) && $url !== ''
        ));
    }

    /**
     * Whether the modal opens on top of another one, or is shown again because the one
     * on top of it closes.
     */
    protected function isPlacedByClient(): bool
    {
        $return = $this->request->header('X-Inertia-Modal-Return');

        // The client ignores the header as well when it says `false`.
        return ($return && $return !== 'false') || $this->request->header('X-Inertia-Modal-Close');
    }

    /**
     * Whether the URL shows the same modal as the request. Only the path and query
     * string are compared, since the origin seen by the client can differ from the one
     * seen behind a proxy.
     *
     * A modal may be reached again with other query parameters, such as the active
     * tab. These are ignored unless both URLs have a different value for the same
     * parameter. Between modals that share a path the query string is all that sets
     * them apart, so it then has to match exactly.
     */
    protected function isRequestedModal(string $url, bool $exactly): bool
    {
        [$path, $query] = $this->pathAndQuery($url);
        [$requestedPath, $requestedQuery] = $this->pathAndQuery($this->request->fullUrl());

        if ($path !== $requestedPath) {
            return false;
        }

        if ($exactly || $this->isRequestedFromPath($path)) {
            return $query === $requestedQuery;
        }

        return array_intersect_key($query, $requestedQuery) === array_intersect_key($requestedQuery, $query);
    }

    protected function isRequestedFromPath(string $path): bool
    {
        $url = $this->request->header('X-Inertia-Modal-URL') ?? $this->request->headers->get('referer');

        return $url && $this->pathAndQuery($url)[0] === $path;
    }

    /**
     * @return array{string, array<int|string, mixed>}
     */
    protected function pathAndQuery(string $url): array
    {
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);
        ksort($query);

        return [rawurldecode(rtrim((string) parse_url($url, PHP_URL_PATH), '/')), $query];
    }
}
