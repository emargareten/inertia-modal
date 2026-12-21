<?php

namespace Emargareten\InertiaModal\Tests;

use Illuminate\Routing\Controller;
use Inertia\Inertia;
use Inertia\Response;

class StatusController extends Controller
{
    protected ?string $status;

    public function __construct()
    {
        $this->status = request('status');
    }

    public function index(): Response
    {
        return Inertia::render('Items', ['status' => $this->status]);
    }
}
