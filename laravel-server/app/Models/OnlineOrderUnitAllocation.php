<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class OnlineOrderUnitAllocation extends Model
{
    use HasUuids;

    protected $fillable = ['online_order_id', 'online_order_item_id', 'inventory_unit_id', 'claim_token', 'picked_by'];
}
