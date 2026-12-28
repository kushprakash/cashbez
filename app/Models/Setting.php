<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Setting extends Model
{
    use HasFactory;

    protected $fillable = [
        'user_id',
        'company_name',
        'logo',
        'footer_logo',
        'favicon',
        'playstore_qr_img',
        'playstore_url',
        'sign',
        'about',
        'copy_right',
        'address',
        'email',
        'website',
        'whatsapp_no',
        'mobile_no',
        'landline_no',
        'map_url',
        'meta_title',
        'meta_keyword',
        'meta_description',
        'theme_color_primary',
        'theme_color_secondary',
        'currency_code',
        'paytm_upi_id',
        'paytm_mid',
        'paytm_sign',
        'call_back_url',
        'smtp_host',
        'smtp_port',
        'smtp_user',
        'smtp_password',
        'sender_id',
        'apikey',
        'utility_chanel',
        'min_balance',
        'va_create_charge',
        'va_receive_charge',
        'api_vpa_receive_charge',
        'status',
    ];

    protected $appends = [
        'logo_url',
        'footer_logo_url', 
        'favicon_url',
        'playstore_qr_img_url'
    ];

    protected $casts = [
        'status' => 'boolean',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    // Relationship with User
    public function user()
    {
        return $this->belongsTo(User::class);
    }

    // Accessor for logo URL
    public function getLogoUrlAttribute()
    {
        // If logo already contains a full URL, return as is, otherwise build URL
        return $this->logo ? (filter_var($this->logo, FILTER_VALIDATE_URL) ? $this->logo : url('storage/' . $this->logo)) : null;
    }

    // Accessor for footer logo URL
    public function getFooterLogoUrlAttribute()
    {
        // If footer_logo already contains a full URL, return as is, otherwise build URL
        return $this->footer_logo ? (filter_var($this->footer_logo, FILTER_VALIDATE_URL) ? $this->footer_logo : url('storage/' . $this->footer_logo)) : null;
    }

    // Accessor for favicon URL
    public function getFaviconUrlAttribute()
    {
        // If favicon already contains a full URL, return as is, otherwise build URL
        return $this->favicon ? (filter_var($this->favicon, FILTER_VALIDATE_URL) ? $this->favicon : url('storage/' . $this->favicon)) : null;
    }

    // Accessor for playstore QR img URL
    public function getPlaystoreQrImgUrlAttribute()
    {
        return $this->playstore_qr_img ? (filter_var($this->playstore_qr_img, FILTER_VALIDATE_URL) ? $this->playstore_qr_img : url('storage/' . $this->playstore_qr_img)) : null;
    }

    // Get the first (and typically only) setting record
    public static function getSettings()
    {
        return self::first();
    }

    // Update or create settings
    public static function updateOrCreateSettings(array $data)
    {
        $userId = $data['user_id'] ?? null;
        
        if (!$userId) {
            throw new \Exception('User ID is required for settings');
        }
        
        $setting = self::where('user_id', $userId)->first();
        
        if ($setting) {
            $setting->update($data);
            return $setting;
        }
        
        return self::create($data);
    }

    /**
     * Resolve effective branding admin_id for a User (role 2 white-label or super admin 1)
     */
    public static function resolveBrandingAdminId($user): int
    {
        if (!$user) {
            return 1;
        }
        if ((int) ($user->role ?? 0) === 1 || (int) ($user->id ?? 0) === 1) {
            return 1;
        }
        if ((int) ($user->role ?? 0) === 2) {
            return (int) $user->id;
        }
        if (!empty($user->admin_mid)) {
            $adminUser = User::where('mid', $user->admin_mid)->first();
            if ($adminUser) {
                if ((int) $adminUser->role === 2) {
                    return (int) $adminUser->id;
                }
                if ((int) $adminUser->role === 1 || (int) $adminUser->id === 1) {
                    return 1;
                }
                return (int) ($adminUser->admin_id ?? $adminUser->id);
            }
        }
        if (!empty($user->refer_by)) {
            $referUser = User::where('mid', $user->refer_by)->first();
            if ($referUser) {
                return self::resolveBrandingAdminId($referUser);
            }
        }
        return (int) ($user->admin_id ?? 1);
    }

    /**
     * Get normalized branding payload for a given admin user_id from settings table
     */
    public static function getBrandingByAdminId($adminId): array
    {
        $resolvedId = (int) ($adminId ?: 1);
        $setting = self::where('user_id', $resolvedId)->first();

        if (!$setting && $resolvedId !== 1) {
            $setting = self::where('user_id', 1)->first();
        }
        if (!$setting) {
            $setting = self::where('status', 1)->first() ?? self::first();
        }

        $formatAsset = function ($val) {
            if (empty($val)) {
                return null;
            }
            return filter_var($val, FILTER_VALIDATE_URL) ? $val : url('storage/' . $val);
        };

        return [
            'admin_id' => $resolvedId,
            'user_id' => $setting ? (int) $setting->user_id : $resolvedId,
            'company_name' => $setting->company_name ?? null,
            'logo' => $setting ? ($setting->logo_url ?? $formatAsset($setting->logo)) : null,
            'footer_logo' => $setting ? ($setting->footer_logo_url ?? $formatAsset($setting->footer_logo)) : null,
            'favicon' => $setting ? ($setting->favicon_url ?? $formatAsset($setting->favicon)) : null,
            'sign' => $setting ? $formatAsset($setting->sign) : null,
            'about' => $setting->about ?? null,
            'copy_right' => $setting->copy_right ?? null,
            'address' => $setting->address ?? null,
            'email' => $setting->email ?? null,
            'website' => $setting->website ?? null,
            'whatsapp_no' => $setting->whatsapp_no ?? null,
            'mobile_no' => $setting->mobile_no ?? null,
            'landline_no' => $setting->landline_no ?? null,
            'theme_color_primary' => $setting->theme_color_primary ?? null,
            'theme_color_secondary' => $setting->theme_color_secondary ?? null,
            'playstore_url' => $setting->playstore_url ?? null,
            'playstore_qr_img' => $setting ? ($setting->playstore_qr_img_url ?? $formatAsset($setting->playstore_qr_img)) : null,
        ];
    }

    /**
     * Get normalized branding payload for a User model
     */
    public static function getBrandingForUser($user): array
    {
        return self::getBrandingByAdminId(self::resolveBrandingAdminId($user));
    }
}
