<?php

use App\Models\PermissionGroup;
use Illuminate\Database\Migrations\Migration;

/** manage_billing granted nothing until 2026-12-10 (Billing was owner-only), so
 * no group held it by choice. Strip it so the key becoming real doesn't
 * silently open Billing to every Admin. See DEC-015. */
return new class extends Migration
{
    public function up(): void
    {
        PermissionGroup::withTrashed()
            ->where('permissions', 'like', '%manage_billing%')
            ->chunkById(200, function ($groups) {
                foreach ($groups as $group) {
                    $granted = is_array($group->permissions) ? $group->permissions : [];
                    $kept = array_values(array_diff($granted, ['manage_billing']));
                    if (count($kept) === count($granted)) {
                        continue;
                    }
                    $group->permissions = $kept;
                    $group->_version = (int) ($group->_version ?? 1) + 1;
                    $group->save();
                }
            });
    }

    public function down(): void {}
};
