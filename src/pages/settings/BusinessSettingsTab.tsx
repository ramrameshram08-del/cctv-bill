import { zodResolver } from '@hookform/resolvers/zod'
import { ImagePlus, Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { AlertBanner } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect, Textarea } from '@/components/ui/form-controls'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives'
import { Switch } from '@/components/ui/overlays'
import { validateGstin } from '@/lib/gstin'
import { compressImage } from '@/lib/image-compress'
import { useSignedAssetUrl, useUpdateBusinessSettings } from '@/lib/queries'
import { requireSupabase } from '@/lib/supabase'
import type { BusinessSettings, IndianState } from '@/lib/types'
import { formatBytes } from '@/lib/utils'

const BusinessSchema = z
  .object({
    legal_name: z.string().trim().min(1, 'Legal business name is required.'),
    trade_name: z.string().trim(),
    address_line1: z.string().trim(),
    address_line2: z.string().trim(),
    city: z.string().trim(),
    pincode: z.string().trim().refine((v) => v === '' || /^[0-9]{6}$/.test(v), 'Enter a 6-digit PIN code.'),
    state_code: z.string().min(1, 'Select your business state.'),
    phone: z.string().trim(),
    email: z.string().trim().refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email.'),
    gstin: z.string().trim().transform((v) => v.toUpperCase()),
    pan: z.string().trim().transform((v) => v.toUpperCase()).refine((v) => v === '' || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v), 'PAN format should be like ABCDE1234F.'),
    gst_type: z.enum(['regular', 'composition', 'unregistered']),
    turnover_band: z.enum(['up_to_5cr', 'above_5cr']),
    rule46_check_mode: z.enum(['total', 'taxable']),
    eway_interstate_limit: z.string().refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Enter a valid rupee amount.'),
    eway_intrastate_limit: z.string().refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Enter a valid rupee amount.'),
    default_rcm: z.boolean(),
    default_due_days: z.coerce.number().int().min(0).max(365),
    bank_name: z.string().trim(),
    bank_account_name: z.string().trim(),
    bank_account_no: z.string().trim(),
    bank_ifsc: z.string().trim().transform((v) => v.toUpperCase()),
    bank_branch: z.string().trim(),
    upi_id: z.string().trim(),
    upi_payee_name: z.string().trim(),
    terms_and_conditions: z.string(),
  })
  .superRefine((val, ctx) => {
    if (val.gst_type !== 'unregistered' && val.gstin) {
      const check = validateGstin(val.gstin)
      if (!check.valid) {
        ctx.addIssue({ code: 'custom', path: ['gstin'], message: check.error ?? 'Invalid GSTIN.' })
      }
    }
    if (val.gst_type === 'unregistered' && val.gstin) {
      ctx.addIssue({
        code: 'custom',
        path: ['gstin'],
        message: 'Unregistered businesses cannot store a GSTIN.',
      })
    }
  })

type BusinessFormValues = z.input<typeof BusinessSchema>
type BusinessFormOutput = z.output<typeof BusinessSchema>

export function BusinessSettingsTab({
  settings,
  states,
}: {
  settings: BusinessSettings
  states: IndianState[]
}) {
  const updateMutation = useUpdateBusinessSettings()
  const logoUrl = useSignedAssetUrl('business-assets', settings.logo_storage_path)
  const sigUrl = useSignedAssetUrl('business-assets', settings.signature_storage_path)
  const [uploading, setUploading] = useState<'logo' | 'signature' | null>(null)

  const form = useForm<BusinessFormValues, unknown, BusinessFormOutput>({
    resolver: zodResolver(BusinessSchema),
    defaultValues: {
      legal_name: settings.legal_name,
      trade_name: settings.trade_name,
      address_line1: settings.address_line1,
      address_line2: settings.address_line2,
      city: settings.city,
      pincode: settings.pincode,
      state_code: settings.state_code ?? '',
      phone: settings.phone,
      email: settings.email,
      gstin: settings.gstin,
      pan: settings.pan,
      gst_type: settings.gst_type,
      turnover_band: settings.turnover_band,
      rule46_check_mode: settings.rule46_check_mode,
      eway_interstate_limit: String(settings.eway_interstate_limit ?? '50000.00'),
      eway_intrastate_limit: String(settings.eway_intrastate_limit ?? '50000.00'),
      default_rcm: settings.default_rcm,
      default_due_days: settings.default_due_days,
      bank_name: settings.bank_name,
      bank_account_name: settings.bank_account_name,
      bank_account_no: settings.bank_account_no,
      bank_ifsc: settings.bank_ifsc,
      bank_branch: settings.bank_branch,
      upi_id: settings.upi_id,
      upi_payee_name: settings.upi_payee_name,
      terms_and_conditions: settings.terms_and_conditions,
    },
  })

  const watchedGstin = useWatch({ control: form.control, name: 'gstin' })
  const watchedTurnover = useWatch({ control: form.control, name: 'turnover_band' })
  const watchedGstType = useWatch({ control: form.control, name: 'gst_type' })
  const watchedRcm = useWatch({ control: form.control, name: 'default_rcm' })

  useEffect(() => {
    const check = validateGstin(watchedGstin ?? '')
    if (check.valid && check.stateCode && states.some((s) => s.code === check.stateCode)) {
      form.setValue('state_code', check.stateCode, { shouldValidate: true })
    }
  }, [watchedGstin, states, form])

  const onSubmit = async (values: BusinessFormOutput) => {
    try {
      await updateMutation.mutateAsync({
        ...values,
        state_code: values.state_code || null,
        onboarding_completed: true,
      })
      toast.success('Business settings saved.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save settings.')
    }
  }

  const handleAssetUpload = async (kind: 'logo' | 'signature', file: File | undefined) => {
    if (!file) return
    setUploading(kind)
    try {
      const compressed = await compressImage(file, {
        maxWidth: kind === 'logo' ? 600 : 800,
        maxHeight: kind === 'logo' ? 600 : 320,
        quality: 0.85,
      })
      const path = `${kind}/${kind}-${Date.now()}.${compressed.ext}`
      const sb = requireSupabase()
      const { error: upErr } = await sb.storage
        .from('business-assets')
        .upload(path, compressed.blob, { contentType: compressed.mimeType, upsert: false })
      if (upErr) throw upErr

      await updateMutation.mutateAsync(
        kind === 'logo' ? { logo_storage_path: path } : { signature_storage_path: path },
      )
      toast.success(`${kind === 'logo' ? 'Logo' : 'Signature'} uploaded (${formatBytes(compressed.blob.size)}).`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed.')
    } finally {
      setUploading(null)
    }
  }

  const errors = form.formState.errors

  return (
    <form onSubmit={(e) => void form.handleSubmit(onSubmit)(e)} className="space-y-5 pb-20 lg:pb-0" noValidate>
      {watchedTurnover === 'above_5cr' ? (
        <AlertBanner variant="warning" title="E-invoicing mandatory above ₹5 crore">
          Government e-invoicing (IRN &amp; signed QR) is compulsory for B2B invoices and exports above ₹5 crore AATO. This version does not generate IRNs.
        </AlertBanner>
      ) : null}

      {watchedGstType === 'composition' ? (
        <AlertBanner variant="info" title="Composition scheme mode">
          Invoices will print as <strong>Bill of Supply</strong> with no tax and the notice: “Composition taxable person, not eligible to collect tax on supplies”.
        </AlertBanner>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Business Identity &amp; Address</CardTitle>
          <CardDescription>Printed on every invoice snapshot. Updating this never changes old finalised invoices.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Legal name *" error={errors.legal_name?.message}>
            <Input {...form.register('legal_name')} placeholder="As per GST / registration" />
          </Field>
          <Field label="Trade name" error={errors.trade_name?.message}>
            <Input {...form.register('trade_name')} placeholder="Display name on invoices" />
          </Field>
          <Field label="Address line 1" error={errors.address_line1?.message}>
            <Input {...form.register('address_line1')} placeholder="Shop / building / street" />
          </Field>
          <Field label="Address line 2" error={errors.address_line2?.message}>
            <Input {...form.register('address_line2')} placeholder="Area / landmark" />
          </Field>
          <Field label="City" error={errors.city?.message}>
            <Input {...form.register('city')} />
          </Field>
          <Field label="PIN code" error={errors.pincode?.message}>
            <Input {...form.register('pincode')} inputMode="numeric" maxLength={6} />
          </Field>
          <Field label="State *" error={errors.state_code?.message}>
            <NativeSelect {...form.register('state_code')}>
              <option value="">Select state…</option>
              {states.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.name}
                  {s.is_ut_without_legislature ? ' (UTGST)' : ''}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Phone" error={errors.phone?.message}>
            <Input {...form.register('phone')} inputMode="tel" />
          </Field>
          <Field label="Email" error={errors.email?.message} className="sm:col-span-2">
            <Input {...form.register('email')} type="email" inputMode="email" />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>GST Registration &amp; Compliance</CardTitle>
          <CardDescription>Confirm registration type and HSN/e-way limits with your CA.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="GST registration type" error={errors.gst_type?.message}>
            <NativeSelect {...form.register('gst_type')}>
              <option value="regular">Regular</option>
              <option value="composition">Composition</option>
              <option value="unregistered">Unregistered</option>
            </NativeSelect>
          </Field>
          <Field label="Annual turnover band" error={errors.turnover_band?.message}>
            <NativeSelect {...form.register('turnover_band')}>
              <option value="up_to_5cr">Up to ₹5 crore (4-digit HSN on B2B)</option>
              <option value="above_5cr">Above ₹5 crore (6-digit HSN on all)</option>
            </NativeSelect>
          </Field>
          <Field label="GSTIN" error={errors.gstin?.message}>
            <Input
              {...form.register('gstin')}
              maxLength={15}
              className="uppercase font-mono"
              disabled={watchedGstType === 'unregistered'}
              placeholder={watchedGstType === 'unregistered' ? 'Not applicable' : '15-character GSTIN'}
            />
          </Field>
          <Field label="PAN" error={errors.pan?.message}>
            <Input {...form.register('pan')} maxLength={10} className="uppercase font-mono" placeholder="ABCDE1234F" />
          </Field>
          <Field label="Inter-state e-way reminder (₹)" error={errors.eway_interstate_limit?.message}>
            <Input {...form.register('eway_interstate_limit')} inputMode="decimal" />
          </Field>
          <Field label="Intra-state e-way reminder (₹)" error={errors.eway_intrastate_limit?.message}>
            <Input {...form.register('eway_intrastate_limit')} inputMode="decimal" />
          </Field>
          <Field label="Unregistered ₹50,000 check mode" error={errors.rule46_check_mode?.message}>
            <NativeSelect {...form.register('rule46_check_mode')}>
              <option value="total">Total invoice value incl. GST (safer default)</option>
              <option value="taxable">Taxable value only</option>
            </NativeSelect>
          </Field>
          <Field label="Default payment due days" error={errors.default_due_days?.message}>
            <Input {...form.register('default_due_days')} type="number" inputMode="numeric" min={0} max={365} />
          </Field>
          <div className="flex items-center justify-between rounded-lg border border-[rgb(var(--border))] p-3.5 sm:col-span-2">
            <div>
              <p className="text-sm font-medium">Default Reverse Charge (RCM)</p>
              <p className="text-xs text-[rgb(var(--fg-muted))]">Printed on invoices as Yes / No. Normally keep No.</p>
            </div>
            <Switch
              checked={watchedRcm}
              onCheckedChange={(v) => form.setValue('default_rcm', v)}
              aria-label="Default reverse charge"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Bank, UPI QR &amp; Terms</CardTitle>
          <CardDescription>Printed in the invoice footer with a UPI QR code for the balance due.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Bank name"><Input {...form.register('bank_name')} /></Field>
          <Field label="Account holder name"><Input {...form.register('bank_account_name')} /></Field>
          <Field label="Account number"><Input {...form.register('bank_account_no')} className="font-mono" /></Field>
          <Field label="IFSC code"><Input {...form.register('bank_ifsc')} className="uppercase font-mono" /></Field>
          <Field label="Branch"><Input {...form.register('bank_branch')} /></Field>
          <Field label="UPI ID"><Input {...form.register('upi_id')} placeholder="business@upi" /></Field>
          <Field label="UPI payee name" className="sm:col-span-2"><Input {...form.register('upi_payee_name')} /></Field>
          <Field label="Default invoice terms" className="sm:col-span-2">
            <Textarea {...form.register('terms_and_conditions')} placeholder="Warranty, payment terms, jurisdiction..." />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Logo &amp; Authorised Signature</CardTitle>
          <CardDescription>Images are automatically compressed before upload to save free storage space.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <AssetUploadBox
            title="Business Logo"
            previewUrl={logoUrl.data ?? null}
            uploading={uploading === 'logo'}
            onSelect={(file) => void handleAssetUpload('logo', file)}
          />
          <AssetUploadBox
            title="Authorised Signature"
            previewUrl={sigUrl.data ?? null}
            uploading={uploading === 'signature'}
            onSelect={(file) => void handleAssetUpload('signature', file)}
          />
        </CardContent>
      </Card>

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 flex justify-end rounded-xl border border-[rgb(var(--border))] bg-[rgb(var(--surface))]/95 p-3 shadow-sm backdrop-blur lg:bottom-4">
        <Button type="submit" size="lg" disabled={updateMutation.isPending}>
          <Save className="h-4 w-4" />
          {updateMutation.isPending ? 'Saving…' : 'Save business settings'}
        </Button>
      </div>
    </form>
  )
}

function Field({
  label,
  error,
  className,
  children,
}: {
  label: string
  error?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={className ? `space-y-1.5 ${className}` : 'space-y-1.5'}>
      <Label>{label}</Label>
      {children}
      {error ? <p className="text-xs text-[rgb(var(--danger))]">{error}</p> : null}
    </div>
  )
}

function AssetUploadBox({
  title,
  previewUrl,
  uploading,
  onSelect,
}: {
  title: string
  previewUrl: string | null
  uploading: boolean
  onSelect: (file: File | undefined) => void
}) {
  const inputId = `upload-${title.toLowerCase().replace(/\s+/g, '-')}`
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-dashed border-[rgb(var(--border))] p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{title}</p>
        <label
          htmlFor={inputId}
          className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-md border border-[rgb(var(--border))] bg-[rgb(var(--surface))] px-3 text-xs font-medium hover:bg-[rgb(var(--surface-muted))]"
        >
          <ImagePlus className="h-4 w-4" />
          {uploading ? 'Uploading…' : previewUrl ? 'Replace' : 'Upload'}
        </label>
        <input
          id={inputId}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          disabled={uploading}
          onChange={(e) => {
            onSelect(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      <div className="flex h-24 items-center justify-center rounded-md bg-[rgb(var(--surface-muted))]">
        {previewUrl ? (
          <img src={previewUrl} alt={title} className="max-h-20 max-w-full object-contain" />
        ) : (
          <span className="text-xs text-[rgb(var(--fg-muted))]">No image uploaded</span>
        )}
      </div>
    </div>
  )
}
