<?php

namespace Emargareten\InertiaModal;

use Closure;
use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Contracts\Support\Responsable;
use Illuminate\Http\Request;
use Illuminate\Routing\Router;
use Inertia\AlwaysProp;
use Inertia\DeferProp;
use Inertia\Deferrable;
use Inertia\IgnoreFirstLoad;
use Inertia\Mergeable;
use Inertia\MergeProp;
use Inertia\Onceable;
use Inertia\OnceProp;
use Inertia\OptionalProp;
use Inertia\PropertyContext;
use Inertia\ProvidesInertiaProperties;
use Inertia\ProvidesInertiaProperty;
use Inertia\ProvidesScrollMetadata;
use Inertia\RenderContext;
use Inertia\ScrollMetadata;
use Inertia\ScrollProp;
use ReflectionProperty;

/**
 * Lets the props of a modal use the request for the modal. Inertia resolves them together
 * with the props of the page behind the modal, while the application handles the request
 * for that page.
 */
class ModalProps
{
    /**
     * @param  Request  $request  The request for the modal.
     * @param  Router|null  $router  The router that has the route of the modal as the current one.
     */
    public function __construct(
        protected Request $request,
        protected ?Router $router = null
    ) {}

    /**
     * Bind a prop to the request, or every prop in an array.
     */
    public function bind(mixed $prop): mixed
    {
        return $this->needsRequest($prop) ? fn () => $this->resolve($prop) : $this->bindNested($prop);
    }

    /**
     * Whether Inertia calls the prop or turns it into an array, which may use the request.
     * The types of props and the objects that provide props are taken care of separately.
     */
    protected function needsRequest(mixed $prop): bool
    {
        if (! is_object($prop) || $this->isPropType($prop)) {
            return false;
        }

        return is_callable($prop) || (! $prop instanceof ProvidesInertiaProperty
            && ($prop instanceof Arrayable || $prop instanceof Responsable));
    }

    /**
     * Bind what a prop consists of. Inertia does not call the prop itself anymore.
     */
    protected function bindNested(mixed $prop): mixed
    {
        return match (true) {
            is_array($prop) => $this->bindArray($prop),
            $prop instanceof ScrollProp => $this->bindScrollProp($prop),
            $prop instanceof AlwaysProp, $prop instanceof MergeProp => $this->change($prop, 'value', $this->bind(...)),
            $prop instanceof DeferProp, $prop instanceof OnceProp, $prop instanceof OptionalProp => $this->change($prop, 'callback', $this->bind(...)),
            $prop instanceof ProvidesInertiaProperty => $this->bindProperty($prop),
            default => $prop,
        };
    }

    /**
     * Bind the props in an array. Inertia only lets objects at a numeric key provide props,
     * whatever else they are.
     *
     * @param  array<array-key, mixed>  $props
     * @return array<array-key, mixed>
     */
    protected function bindArray(array $props): array
    {
        foreach ($props as $key => $prop) {
            $props[$key] = is_numeric($key) && $prop instanceof ProvidesInertiaProperties
                ? $this->bindProperties($prop)
                : $this->bind($prop);
        }

        return $props;
    }

    /**
     * Get the value of a prop, like Inertia does.
     */
    protected function resolve(object $prop): mixed
    {
        return $this->bindNested($this->call(
            fn () => $this->toValue(is_callable($prop) ? app()->call($prop) : $prop)
        ));
    }

    /**
     * Turn an object into an array, like Inertia does after calling a prop.
     */
    protected function toValue(mixed $value): mixed
    {
        if ($this->isPropType($value) || $value instanceof ProvidesInertiaProperty) {
            return $value;
        }

        if ($value instanceof Arrayable) {
            return $value->toArray();
        }

        if ($value instanceof Responsable) {
            $response = $value->toResponse($this->request);

            return method_exists($response, 'getData') ? $response->getData(true) : $value;
        }

        return $value;
    }

    protected function call(Closure $callback): mixed
    {
        return CurrentRequest::swap($this->request, $callback, $this->router);
    }

    /**
     * Whether Inertia needs the object itself, because it tells how to load the prop.
     */
    protected function isPropType(mixed $prop): bool
    {
        return $prop instanceof AlwaysProp
            || $prop instanceof Deferrable
            || $prop instanceof IgnoreFirstLoad
            || $prop instanceof Mergeable
            || $prop instanceof Onceable;
    }

    /**
     * Inertia gets the pagination details from the value of the prop, which is then already
     * an array. These come from the paginator that the prop turned into that array instead.
     */
    protected function bindScrollProp(ScrollProp $prop): ScrollProp
    {
        // The application already resolved it, with the request of the modal.
        if ((new ReflectionProperty($prop, 'resolved'))->getValue($prop) !== null) {
            return $prop;
        }

        $paginator = null;

        $prop = $this->change($prop, 'value', function (mixed $value) use (&$paginator) {
            return function () use ($value, &$paginator) {
                return $this->call(function () use ($value, &$paginator) {
                    $paginator = is_object($value) && is_callable($value) ? app()->call($value) : $value;

                    return $this->toValue($paginator);
                });
            };
        });

        return $this->change($prop, 'metadata', function (mixed $metadata) use (&$paginator) {
            if ($metadata instanceof ProvidesScrollMetadata) {
                return $metadata;
            }

            return function () use ($metadata, &$paginator) {
                return $this->call(fn () => $metadata ? $metadata($paginator) : ScrollMetadata::fromPaginator($paginator));
            };
        });
    }

    protected function bindProperty(ProvidesInertiaProperty $prop): ProvidesInertiaProperty
    {
        $provide = fn (PropertyContext $context) => $this->resolve(
            fn () => $prop->toInertiaProperty(new PropertyContext($context->key, $context->props, $this->request))
        );

        return new class($provide) implements ProvidesInertiaProperty
        {
            public function __construct(private Closure $provide) {}

            public function toInertiaProperty(PropertyContext $prop): mixed
            {
                return ($this->provide)($prop);
            }
        };
    }

    protected function bindProperties(ProvidesInertiaProperties $props): ProvidesInertiaProperties
    {
        $provide = fn (RenderContext $context) => $this->bind($this->call(
            fn () => collect($props->toInertiaProperties(new RenderContext($context->component, $this->request)))->all()
        ));

        return new class($provide) implements ProvidesInertiaProperties
        {
            public function __construct(private Closure $provide) {}

            public function toInertiaProperties(RenderContext $context): iterable
            {
                return ($this->provide)($context);
            }
        };
    }

    /**
     * Change a property of a copy of the prop.
     *
     * @template TProp of object
     *
     * @param  TProp  $prop
     * @return TProp
     */
    protected function change(object $prop, string $name, Closure $callback): object
    {
        $prop = clone $prop;
        $property = new ReflectionProperty($prop, $name);

        $property->setValue($prop, $callback($property->getValue($prop)));

        return $prop;
    }
}
