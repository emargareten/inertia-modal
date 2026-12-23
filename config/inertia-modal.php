<?php

return [
    /*
     * Shared props to leave out of modal responses, unless the modal refreshes its
     * backdrop or is opened directly. This is useful for expensive data that only
     * the page behind the modal needs.
     */
    'exclude_shared_props' => [
        // 'auth',
    ],
];
