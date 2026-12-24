<?php

namespace Emargareten\InertiaModal;

use BackedEnum;
use Closure;
use Emargareten\InertiaModal\Testing\ModalAssertions;
use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Foundation\Http\Events\RequestHandled;
use Illuminate\Routing\Events\RouteMatched;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;
use Illuminate\Testing\TestResponse;
use Inertia\ResponseFactory;
use UnitEnum;

class InertiaModalServiceProvider extends ServiceProvider
{
    /**
     * Bootstrap any package services.
     */
    public function boot(): void
    {
        ResponseFactory::macro('modal', function (
            BackedEnum|UnitEnum|string $component,
            array|Arrayable $props = []
        ) {
            return new Modal($component, $props);
        });

        // The browser loads the page behind a modal by itself, while the user is at the modal. So
        // that page is not the previous URL, which `back()` uses when there is no referer.
        Event::listen(RouteMatched::class, function (RouteMatched $event) {
            if ($event->request->hasHeader('X-Inertia-Modal-Direct')) {
                $event->request->attributes->set(self::class, config('inertia.store_previous_url'));
                config(['inertia.store_previous_url' => false]);
            }
        });

        // The next request may use the same application, such as in a test.
        Event::listen(RequestHandled::class, function (RequestHandled $event) {
            if ($event->request->attributes->has(self::class)) {
                config(['inertia.store_previous_url' => $event->request->attributes->get(self::class)]);
            }
        });

        if (class_exists(TestResponse::class)) {
            TestResponse::macro('assertModal', function (?string $component = null, ?string $baseUrl = null) {
                ModalAssertions::assertShowsModal($this, $component, $baseUrl);

                return $this;
            });

            TestResponse::macro('assertModalProps', function (Closure $callback) {
                ModalAssertions::assertProps($this, $callback);

                return $this;
            });
        }
    }
}
