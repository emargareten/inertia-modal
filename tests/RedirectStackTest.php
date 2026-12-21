<?php

namespace Emargareten\InertiaModal\Tests;

use Emargareten\InertiaModal\RedirectStack;
use Illuminate\Http\Request;

class RedirectStackTest extends TestCase
{
    private const ITEM = 'https://app.test/items/1';

    private const TASK = 'https://app.test/tasks/5';

    private const LIST = 'https://app.test/items?status=open';

    /**
     * Get the close URLs for a modal, given the ones that the client sends.
     *
     * @param  list<string>  $urls
     * @return list<string>
     */
    private function closeURLs(string $modal, array $urls, array $headers = []): array
    {
        $request = Request::create($modal);

        $request->headers->add([
            'X-Inertia-Modal-Redirect' => $urls[0],
            'X-Inertia-Modal-Redirect-Stack' => json_encode(array_slice($urls, 1)),
            ...$headers,
        ]);

        return (new RedirectStack($request))->urls();
    }

    public function test_it_is_empty_without_a_close_url()
    {
        $this->assertSame([], (new RedirectStack(Request::create(self::ITEM)))->urls());
    }

    public function test_it_uses_the_urls_of_the_client()
    {
        $this->assertSame([self::LIST], $this->closeURLs(self::TASK, [self::LIST]));
        $this->assertSame([self::ITEM, self::LIST], $this->closeURLs(self::TASK, [self::ITEM, self::LIST]));
    }

    public function test_the_return_header_can_be_turned_off()
    {
        $urls = [self::TASK, self::ITEM, self::LIST];

        $this->assertSame($urls, $this->closeURLs(self::ITEM, $urls, ['X-Inertia-Modal-Return' => 'true']));
        $this->assertSame([self::LIST], $this->closeURLs(self::ITEM, $urls, ['X-Inertia-Modal-Return' => 'false']));
    }

    public function test_it_ignores_an_invalid_stack()
    {
        foreach (['not json', '"string"', '[1, null, ""]'] as $stack) {
            $this->assertSame(
                [self::LIST],
                $this->closeURLs(self::TASK, [self::LIST], ['X-Inertia-Modal-Redirect-Stack' => $stack])
            );
        }
    }

    public function test_a_modal_reached_without_closing_the_ones_above_does_not_close_to_itself()
    {
        $this->assertSame([self::LIST], $this->closeURLs(self::ITEM, [self::ITEM, self::LIST]));
        $this->assertSame([self::LIST], $this->closeURLs(self::ITEM, [self::TASK, self::ITEM, self::LIST]));
    }

    public function test_a_modal_that_is_the_page_beneath_every_modal_has_nothing_to_close_to()
    {
        $this->assertSame([], $this->closeURLs(self::ITEM, [self::ITEM], ['X-Inertia-Modal-Close' => 'true']));
        $this->assertSame([], $this->closeURLs(self::ITEM, [self::TASK, self::ITEM]));
        $this->assertSame(
            [self::LIST],
            $this->closeURLs('https://app.test/items?edit=1', [self::LIST]),
            'A modal can share the path of its page.'
        );
    }

    public function test_a_modal_is_recognized_behind_a_proxy_and_by_a_query_string_in_another_order()
    {
        $this->assertSame(
            [self::LIST],
            $this->closeURLs('http://localhost/items/1?b=1&a[]=x', [self::ITEM.'?a%5B%5D=x&b=1', self::LIST])
        );
    }

    public function test_a_modal_is_recognized_with_other_query_parameters()
    {
        $this->assertSame([self::LIST], $this->closeURLs(self::ITEM.'?tab=tasks', [self::ITEM, self::LIST]));
        $this->assertSame([self::LIST], $this->closeURLs(self::ITEM, [self::ITEM.'?tab=tasks', self::LIST]));
        $this->assertSame(
            [self::ITEM.'?version=1', self::LIST],
            $this->closeURLs(self::ITEM.'?version=2', [self::ITEM.'?version=1', self::LIST])
        );
    }

    public function test_a_modal_opened_with_the_return_header_closes_to_the_previous_one()
    {
        $urls = [self::TASK, self::ITEM, self::LIST];

        $this->assertSame($urls, $this->closeURLs(self::ITEM, $urls, ['X-Inertia-Modal-Return' => 'true']));
    }

    public function test_modals_that_share_a_path_are_told_apart_by_their_query_string()
    {
        $edit = self::ITEM.'?edit=1';
        $urls = [self::ITEM, self::LIST];

        foreach ([
            ['X-Inertia-Modal-Return' => 'true'],
            ['X-Inertia-Modal-Close' => 'true'],
            ['referer' => $edit],
            ['X-Inertia-Modal-URL' => $edit],
            ['X-Inertia-Modal-URL' => $edit, 'referer' => 'https://app.test/'],
        ] as $headers) {
            $this->assertSame($urls, $this->closeURLs($edit, $urls, $headers));
        }

        $this->assertSame([self::LIST], $this->closeURLs(self::ITEM, $urls, ['referer' => $edit]));
    }
}
