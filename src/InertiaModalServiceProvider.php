<?php

namespace Emargareten\InertiaModal;

use BackedEnum;
use Closure;
use Emargareten\InertiaModal\Testing\ModalAssertions;
use Illuminate\Contracts\Support\Arrayable;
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

        if (class_exists(TestResponse::class)) {
            TestResponse::macro('assertModal', function (?string $component = null, ?string $baseURL = null) {
                ModalAssertions::assertShowsModal($this, $component, $baseURL);

                return $this;
            });

            TestResponse::macro('assertModalProps', function (Closure $callback) {
                ModalAssertions::assertProps($this, $callback);

                return $this;
            });
        }
    }
}
