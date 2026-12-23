<?php

namespace App\Services\Units;

use App\Mail\AdminNotification;
use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use App\Models\Notification;
use App\Models\Store;
use App\Models\User;
use App\Services\OnlineOrders\OnlineOrderActor;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Settlement rule 8 (device-tracking design 6.11): a device whose derived on_hand drops below zero
 * was sold twice. One incident per device; alerts in-app and by email; it closes itself once the
 * device is back at zero or above. Both sales stand: nothing is undone.
 */
class SoldTwiceIncidents
{
    public const DAILY_EMAIL_CAP = 10;

    public function __construct(private readonly UnitStock $stock) {}

    public function check(InventoryUnit $unit): void
    {
        $openKey = "sold_twice|{$unit->id}";
        $open = InventoryUnitConflict::where('open_key', $openKey)->first();
        $onHand = $this->stock->onHand($unit);

        if ($onHand >= 0) {
            if ($open) {
                $open->forceFill(['resolved_at' => now(), 'resolution' => $open->resolution ?? 'balanced', 'open_key' => null])->save();
            }

            return;
        }
        if ($open) {
            $open->forceFill(['sale_ids' => $this->stock->saleIds($unit->id)])->save();

            return;
        }

        $store = Store::find($unit->store_id);
        if (! $store) {
            return;
        }
        InventoryUnitConflict::create([
            'owner_user_id' => $store->user_id, 'type' => InventoryUnitConflict::TYPE_SOLD_TWICE, 'holder_unit_id' => $unit->id,
            'sale_ids' => $this->stock->saleIds($unit->id), 'detected_at' => now(), 'open_key' => $openKey,
        ]);
        $this->alert($store, $unit);
    }

    private function alert(Store $store, InventoryUnit $unit): void
    {
        $label = $unit->imei_1 ? "IMEI {$unit->imei_1}" : "S/N {$unit->serial_number}";
        $product = $unit->product->name ?? 'a device';
        $message = "{$label} ({$product}) was recorded as sold twice. Check both sales and reassign the right device in Units needing attention.";

        $recipients = User::where('store_id', $store->id)->get()
            ->filter(fn (User $u) => OnlineOrderActor::holds($u, 'adjust_stock_counts'))
            ->pluck('id')->push($store->user_id)->unique();
        Notification::bulkCreateFor($recipients, ['title' => 'Device sold twice', 'message' => $message, 'type' => 'inventory', 'store_id' => $store->id]);

        $this->email($store, $message);
    }

    private function email(Store $store, string $message): void
    {
        $setting = $store->getAttribute('device_alert_emails');
        if ($setting === 'off') {
            return;
        }
        $today = InventoryUnitConflict::where('owner_user_id', $store->user_id)->where('type', InventoryUnitConflict::TYPE_SOLD_TWICE)
            ->where('detected_at', '>=', now()->startOfDay())->count();
        if ($today > self::DAILY_EMAIL_CAP) {
            return;
        }
        $this->send($store, $message, 'A device was recorded as sold twice');
    }

    /** Recipients follow stores.device_alert_emails: null = owner, owner_and_managers, off. */
    public function send(Store $store, string $message, string $subject): void
    {
        $setting = $store->getAttribute('device_alert_emails');
        if ($setting === 'off') {
            return;
        }
        $to = User::whereKey($store->user_id)->pluck('email');
        if ($setting === 'owner_and_managers') {
            $to = $to->merge(User::where('store_id', $store->id)->get()->filter(fn (User $u) => OnlineOrderActor::holds($u, 'adjust_stock_counts'))->pluck('email'));
        }
        foreach ($to->filter()->unique() as $address) {
            try {
                Mail::to($address)->send(new AdminNotification($message, $subject));
            } catch (\Throwable $e) {
                Log::warning('Sold-twice email could not be sent: '.$e->getMessage());
            }
        }
    }
}
