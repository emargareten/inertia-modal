<?php

namespace Emargareten\InertiaModal;

use BackedEnum;
use Emargareten\InertiaModal\Testing\ModalAssertions;
use Illuminate\Contracts\Support\Arrayable;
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
        $this->publishes([
            __DIR__.'/../config/inertia-modal.php' => config_path('inertia-modal.php'),
        ]);

        ResponseFactory::macro('modal', function (
            BackedEnum|UnitEnum|string $component,
            array|Arrayable $props = []
        ) {
            return new Modal($component, $props);
        });

        Event::listen(RouteMatched::class, function (RouteMatched $event) {
            Backdrop::for($event->request)?->routeMatched($event->route);
        });

        if (class_exists(TestResponse::class)) {
            TestResponse::macro('assertModal', function (?string $component = null, ?string $baseURL = null) {
                ModalAssertions::assertShowsModal($this, $component, $baseURL);

                return $this;
            });
        }
    }
}
