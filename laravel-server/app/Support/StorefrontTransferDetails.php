<?php

namespace App\Support;

use App\Models\Storefront;
use Illuminate\Support\Arr;

/** Bank details kept as fields and composed into payment_instructions; rule in laravel-server/AGENTS.md, "Public storefront endpoints". */
final class StorefrontTransferDetails
{
    public const FIELDS = ['transfer_bank_name', 'transfer_account_number', 'transfer_account_name', 'transfer_note'];

    private const LABELS = [
        'en' => ['transfer_bank_name' => 'Bank: ', 'transfer_account_number' => 'Account number: ', 'transfer_account_name' => 'Account name: '],
        'fr' => ['transfer_bank_name' => 'Banque : ', 'transfer_account_number' => 'Numéro de compte : ', 'transfer_account_name' => 'Titulaire du compte : '],
    ];

    /** @return array<string, array<int, string>> */
    public static function rules(): array
    {
        return [
            'transfer_bank_name' => ['sometimes', 'nullable', 'string', 'max:100'],
            'transfer_account_number' => ['sometimes', 'nullable', 'string', 'regex:/^[0-9A-Za-z \-]{4,34}$/'],
            'transfer_account_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'transfer_note' => ['sometimes', 'nullable', 'string', 'max:600'],
        ];
    }

    /** @param  array<string, mixed>  $details */
    public static function compose(array $details, ?string $locale): ?string
    {
        $labels = self::LABELS[$locale] ?? self::LABELS[StorefrontLocales::DEFAULT];
        $value = fn (string $field) => trim((string) ($details[$field] ?? ''));

        $lines = [];
        foreach ($labels as $field => $label) {
            if ($value($field) !== '') {
                $lines[] = $label.$value($field);
            }
        }

        $text = implode("\n\n", array_filter([implode("\n", $lines), $value('transfer_note')], fn (string $part) => $part !== ''));

        return $text === '' ? null : $text;
    }

    /**
     * Keeps payment_instructions and the transfer fields agreeing whichever path writes them.
     *
     * @param  array<string, mixed>  $settings
     * @return array<string, mixed>
     */
    public static function resolve(Storefront $storefront, array $settings): array
    {
        $sent = Arr::only($settings, self::FIELDS);
        $locale = $settings['locale'] ?? $storefront->locale;
        $stored = $storefront->only(self::FIELDS);

        if ($sent !== [] || (! array_key_exists('payment_instructions', $settings) && array_key_exists('locale', $settings) && array_filter($stored, 'filled') !== [])) {
            $settings['payment_instructions'] = self::compose([...$stored, ...$sent], $locale);
        } elseif (array_key_exists('payment_instructions', $settings) && $settings['payment_instructions'] !== $storefront->payment_instructions) {
            $settings = [...$settings, ...array_fill_keys(self::FIELDS, null)];
        }

        return Storefront::hasTransferColumns() ? $settings : Arr::except($settings, self::FIELDS);
    }
}
