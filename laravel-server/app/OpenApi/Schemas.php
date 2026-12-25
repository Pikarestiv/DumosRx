<?php

namespace App\OpenApi;

use OpenApi\Attributes as OA;

/**
 * Reusable response/schema components referenced across controllers via
 * `ref: '#/components/responses/...'` or `'#/components/schemas/...'`.
 * No runtime behavior: annotation-only, picked up by swagger-php's scan.
 */
#[OA\Response(
    response: 'Unauthorized',
    description: 'Missing or invalid bearer token.',
    content: new OA\JsonContent(
        properties: [new OA\Property(property: 'message', type: 'string', example: 'Unauthenticated.')],
        type: 'object',
    ),
)]
#[OA\Response(
    response: 'Forbidden',
    description: 'Authenticated, but lacks permission for this action.',
    content: new OA\JsonContent(
        properties: [new OA\Property(property: 'message', type: 'string', example: 'This action is unauthorized.')],
        type: 'object',
    ),
)]
#[OA\Response(
    response: 'NotFound',
    description: 'The requested resource does not exist.',
    content: new OA\JsonContent(
        properties: [new OA\Property(property: 'message', type: 'string', example: 'Not found.')],
        type: 'object',
    ),
)]
#[OA\Response(
    response: 'ValidationError',
    description: 'Request failed validation.',
    content: new OA\JsonContent(
        properties: [
            new OA\Property(property: 'message', type: 'string', example: 'The given data was invalid.'),
            new OA\Property(
                property: 'errors',
                type: 'object',
                additionalProperties: new OA\AdditionalProperties(type: 'array', items: new OA\Items(type: 'string')),
            ),
        ],
        type: 'object',
    ),
)]
#[OA\Response(
    response: 'ServerError',
    description: 'Unexpected server-side failure.',
    content: new OA\JsonContent(
        properties: [new OA\Property(property: 'message', type: 'string', example: 'Something went wrong. Please try again.')],
        type: 'object',
    ),
)]
#[OA\Schema(
    schema: 'MessageOnly',
    description: 'Generic acknowledgement response used by many write endpoints.',
    properties: [new OA\Property(property: 'message', type: 'string')],
    type: 'object',
)]
#[OA\Schema(
    schema: 'ReferralRewardPreview',
    properties: [
        new OA\Property(property: 'eligible', type: 'boolean'),
        new OA\Property(property: 'reason', type: 'string', nullable: true),
        new OA\Property(property: 'referrer_name', type: 'string', nullable: true),
        new OA\Property(property: 'reward_percentage', type: 'number'),
    ],
    type: 'object',
)]
#[OA\Schema(
    schema: 'AdminPlanScheduleEntry',
    properties: [
        new OA\Property(property: 'plan', type: 'string'),
        new OA\Property(property: 'is_trial', type: 'boolean'),
        new OA\Property(property: 'start_date', type: 'string', format: 'date-time'),
        new OA\Property(property: 'end_date', type: 'string', format: 'date-time'),
    ],
    type: 'object',
)]
#[OA\Schema(
    schema: 'AdminPlanSchedule',
    properties: [
        new OA\Property(property: 'current', ref: '#/components/schemas/AdminPlanScheduleEntry', nullable: true),
        new OA\Property(property: 'scheduled', ref: '#/components/schemas/AdminPlanScheduleEntry', nullable: true),
        new OA\Property(property: 'trial', ref: '#/components/schemas/AdminPlanScheduleEntry', nullable: true, description: 'The active free trial end-trial would end.'),
        new OA\Property(property: 'covered_after_trial_until', type: 'string', format: 'date-time', nullable: true, description: 'When the latest other active plan ends; a queued plan would start then if the trial were ended now. Null when nothing else covers the account.'),
    ],
    type: 'object',
)]
class Schemas {}
