'use client'

import { useCallback, useEffect, useState } from 'react'
import { AdminNotice } from '@/components/admin/admin-notice'
import { AdminShell } from '@/components/admin/admin-shell'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox, Input, Textarea } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { companyInfo, platform } from '@/lib/config'
import { fetchBrand, saveBrand, type Brand } from '@/lib/api/settings'

export default function AdminSettingsPage() {
  const { toast } = useToast()

  /* ---------- Brand: the one section that persists ---------- */

  const [brand, setBrand] = useState<Brand | null>(null)
  const [savingBrand, setSavingBrand] = useState(false)

  const loadBrand = useCallback(async () => {
    try {
      setBrand((await fetchBrand()).brand)
    } catch (cause) {
      toast({
        tone: 'warn',
        title: 'Could not load branding',
        description: cause instanceof Error ? cause.message : 'Try again.',
      })
    }
  }, [toast])

  useEffect(() => {
    void loadBrand()
  }, [loadBrand])

  async function submitBrand(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSavingBrand(true)

    try {
      const result = await saveBrand({
        name: String(form.get('name') ?? ''),
        wordmark: String(form.get('wordmark') ?? ''),
        tagline: String(form.get('tagline') ?? ''),
        description: String(form.get('description') ?? ''),
      })
      setBrand(result.brand)
      toast({ tone: 'success', title: 'Branding saved', description: result.message })
      /*
       * The brand is read on the server and seeded into a context at the root
       * layout, so a client state update alone would leave the sidebar and
       * the page title showing the old name until the next navigation.
       */
      window.location.reload()
    } catch (cause) {
      toast({
        tone: 'warn',
        title: 'Not saved',
        description: cause instanceof Error ? cause.message : 'Try again.',
      })
    } finally {
      setSavingBrand(false)
    }
  }

  function notifyReadOnly(event: React.FormEvent) {
    event.preventDefault()
    toast({
      tone: 'warn',
      title: 'Not saved',
      description: 'Settings need a backend. Nothing is persisted in this build.',
    })
  }

  return (
    <AdminShell data="live" title="Settings" description="Platform, company and compliance configuration">
      <div className="space-y-6">
        <AdminNotice />

        <Card>
          <CardHeader>
            <CardTitle>Brand</CardTitle>
          </CardHeader>
          <CardBody>
            {brand === null ? (
              <p className="text-sm text-muted">Loading…</p>
            ) : (
              <form onSubmit={submitBrand} className="space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <Input label="Platform name" name="name" defaultValue={brand.name} />
                  <Input label="Wordmark" name="wordmark" defaultValue={brand.wordmark} />
                </div>
                <Input label="Tagline" name="tagline" defaultValue={brand.tagline} />
                <Textarea label="Description" name="description" defaultValue={brand.description} />
                <p className="text-xs leading-relaxed text-muted">
                  These apply across the site, the admin panel and outgoing email. Clear a
                  field to fall back to the built-in default in{' '}
                  <code className="text-ink/80">lib/config.ts</code>.
                </p>
                <Button type="submit" size="sm" loading={savingBrand}>
                  Save brand
                </Button>
              </form>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Company and regulatory information</CardTitle>
              <p className="mt-1 text-sm text-muted">
                Published in the footer, About page and legal documents
              </p>
            </div>
          </CardHeader>
          <CardBody>
            <form onSubmit={notifyReadOnly} className="space-y-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <Input label="Legal entity name" defaultValue={companyInfo.legalName} placeholder="Not set" />
                <Input
                  label="Registration number"
                  defaultValue={companyInfo.registrationNumber}
                  placeholder="Not set"
                />
              </div>
              <Input
                label="Registered address"
                defaultValue={companyInfo.registeredAddress}
                placeholder="Not set"
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <Input
                  label="Jurisdiction"
                  defaultValue={companyInfo.jurisdiction}
                  placeholder="Not set"
                />
                <Input
                  label="Support hours"
                  defaultValue={companyInfo.supportHours}
                  placeholder="Not set"
                />
              </div>
              <Textarea
                label="Regulatory status"
                defaultValue={companyInfo.regulatoryStatus}
                placeholder="Not set"
                hint="Name the regulator and the reference number so a visitor can verify it on the regulator's own register. Leave empty if there is no authorisation — an empty field is published as 'no regulatory claim', which is accurate."
              />

              <div className="rounded-xl border border-negative/25 bg-negative/[0.06] p-4 text-sm leading-relaxed text-ink/75">
                <p className="font-medium text-negative">Do not enter anything unverified here</p>
                <p className="mt-1.5">
                  A licence number, registration or approval published without a matching entry on
                  the regulator's register is a false statement to every visitor who reads it, and
                  an offence in most jurisdictions. Verify before you type.
                </p>
              </div>

              <Button type="submit" size="sm">
                Save company information
              </Button>
            </form>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Platform mode</CardTitle>
          </CardHeader>
          <CardBody>
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4 rounded-xl border border-line bg-base-800 p-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">Demo mode</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted">
                    Currently{' '}
                    <span className={platform.demoMode ? 'text-warn' : 'text-positive'}>
                      {platform.demoMode ? 'on' : 'off'}
                    </span>
                    . While on, every value-moving action is refused and the demonstration banner is
                    shown site-wide. Controlled by{' '}
                    <code className="text-ink/80">NEXT_PUBLIC_DEMO_MODE</code>.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-base-800 p-4">
                <p className="text-sm font-medium text-ink">Backend endpoints</p>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-muted">API base URL</dt>
                    <dd className="num text-ink/90">
                      {platform.apiBaseUrl || 'Not configured — using mock data'}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-muted">Live market data</dt>
                    <dd className="num text-ink/90">
                      {platform.liveMarketData ? 'Enabled' : 'Off — using mock feed'}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-muted">Custody</dt>
                    <dd className="num text-ink/90">
                      {platform.custodyEnabled ? 'Enabled' : 'Off — deposits unavailable'}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-muted">Trading</dt>
                    <dd className="num text-ink/90">
                      {platform.tradingEnabled ? 'Enabled' : 'Off — orders unavailable'}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Compliance checklist</CardTitle>
          </CardHeader>
          <CardBody>
            <p className="text-sm leading-relaxed text-muted">
              Items that must be completed before this platform accepts a single real customer.
              These checkboxes are indicators, not controls.
            </p>
            <div className="mt-5 space-y-3">
              {[
                'Legal entity incorporated and company details published',
                'Regulatory position assessed in every jurisdiction served',
                'Terms, privacy policy and risk disclosure reviewed by a qualified lawyer',
                'AML/KYC programme and sanctions screening in place',
                'Custody arrangements agreed and documented',
                'Fee schedule finalised and published',
                'Complaints procedure and dispute resolution published',
                'Independent security assessment completed',
                'Admin access placed behind server-side authorisation',
              ].map((item) => (
                <Checkbox key={item} label={item} disabled />
              ))}
            </div>
            <div className="mt-5">
              
            </div>
          </CardBody>
        </Card>
      </div>
    </AdminShell>
  )
}
