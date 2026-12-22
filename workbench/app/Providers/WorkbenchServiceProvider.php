<?php

namespace Workbench\App\Providers;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\ServiceProvider;
use Inertia\Inertia;

use function Orchestra\Testbench\workbench_path;

class WorkbenchServiceProvider extends ServiceProvider
{
    public function boot(): void
    {
        Model::unguard();

        $this->loadViewsFrom(workbench_path('resources', 'views'), 'workbench');

        Inertia::setRootView('workbench::app');
    }
}
