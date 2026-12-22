<?php

namespace Workbench\App\Providers;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\ServiceProvider;
use Inertia\Inertia;

use function Orchestra\Testbench\workbench_path;

class WorkbenchServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // The browser tests serve every worker its own database. With the usual php.ini,
        // Testbench does not see the environment variable on the web server.
        if ($database = getenv('DB_DATABASE')) {
            config(['database.connections.sqlite.database' => $database]);
        }
    }

    public function boot(): void
    {
        Model::unguard();

        $this->loadViewsFrom(workbench_path('resources', 'views'), 'workbench');

        Inertia::setRootView('workbench::app');
    }
}
