<?php

namespace Workbench\App\Http\Middleware;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Vite;
use Inertia\Middleware;
use Workbench\App\Models\Person;

class HandleInertiaRequests extends Middleware
{
    protected $rootView = 'workbench::app';

    public function version(Request $request): ?string
    {
        return Vite::manifestHash('workbench');
    }

    public function share(Request $request): array
    {
        return [
            ...parent::share($request),
            'invitation' => fn () => Person::whereNull('joined_at')->oldest('id')->first(['id', 'name']),
        ];
    }
}
