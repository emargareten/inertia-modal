<?php

namespace Emargareten\InertiaModal\Tests;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A resource that shows the tab in the query string of the request.
 */
class TabResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return ['item' => $this->resource, 'tab' => $request->query('tab')];
    }
}
