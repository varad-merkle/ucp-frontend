/**
 * The shopper's account: personal details, default shipping address and regional
 * preferences, saved by the client.
 *
 * Personal details and the address pre-fill a new checkout. Country, state and postal
 * code are entered once, on the address, and are also sent to stores as the UCP
 * `context` market hints (with currency and language), so there is no second copy
 * of them to keep in step. A store may still answer in its own currency or market.
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'

import { api } from '../lib/api'
import { buyerName, initials } from '../lib/format'
import type { AddressProfile, Profile, ProfilePatch } from '../lib/types'
import { useAuth } from '../state/AuthContext'
import { Drawer } from './Drawer'
import { IconCheck, IconGlobe, IconMapPin, IconUser } from './icons'

type Values = {
  first_name: string
  last_name: string
  email: string
  phone: string
  street_address: string
  city: string
  region: string
  postal_code: string
  country: string
  preferred_currency: string
  language: string
}

type Name = keyof Values

const COUNTRIES: [string, string][] = [
  ['US', 'United States'],
  ['CA', 'Canada'],
  ['GB', 'United Kingdom'],
  ['IN', 'India'],
  ['AU', 'Australia'],
  ['DE', 'Germany'],
  ['FR', 'France'],
  ['ES', 'Spain'],
  ['IT', 'Italy'],
  ['NL', 'Netherlands'],
  ['IE', 'Ireland'],
  ['AE', 'United Arab Emirates'],
  ['SG', 'Singapore'],
  ['JP', 'Japan'],
  ['MX', 'Mexico'],
  ['BR', 'Brazil'],
  ['NZ', 'New Zealand'],
  ['ZA', 'South Africa'],
]

const CURRENCIES: [string, string][] = [
  ['USD', 'US Dollar (USD)'],
  ['CAD', 'Canadian Dollar (CAD)'],
  ['GBP', 'British Pound (GBP)'],
  ['EUR', 'Euro (EUR)'],
  ['INR', 'Indian Rupee (INR)'],
  ['AUD', 'Australian Dollar (AUD)'],
  ['AED', 'UAE Dirham (AED)'],
  ['SGD', 'Singapore Dollar (SGD)'],
  ['JPY', 'Japanese Yen (JPY)'],
  ['MXN', 'Mexican Peso (MXN)'],
]

const LANGUAGES: [string, string][] = [
  ['en', 'English'],
  ['en-US', 'English (United States)'],
  ['en-GB', 'English (United Kingdom)'],
  ['en-IN', 'English (India)'],
  ['fr', 'French'],
  ['fr-CA', 'French (Canada)'],
  ['es', 'Spanish'],
  ['de', 'German'],
  ['hi', 'Hindi'],
  ['ja', 'Japanese'],
]

const EMPTY: Values = {
  first_name: '',
  last_name: '',
  email: '',
  phone: '',
  street_address: '',
  city: '',
  region: '',
  postal_code: '',
  country: '',
  preferred_currency: '',
  language: '',
}

/** Backends without the saved-address feature return no `address` section. */
const NO_ADDRESS: AddressProfile = { street_address: null, city: null, region: null, postal_code: null, country: null }

function toValues(profile: Profile): Values {
  const { buyer, market } = profile
  const address = profile.address ?? NO_ADDRESS
  // Older profiles may hold the market hints without an address: show them on the address.
  return {
    first_name: buyer.first_name ?? '',
    last_name: buyer.last_name ?? '',
    email: buyer.email ?? '',
    phone: buyer.phone ?? '',
    street_address: address.street_address ?? '',
    city: address.city ?? '',
    region: address.region ?? market.region ?? '',
    postal_code: address.postal_code ?? market.postal_code ?? '',
    country: address.country ?? market.country ?? '',
    preferred_currency: market.preferred_currency ?? '',
    language: market.language ?? '',
  }
}

/** Every field, with a blank one sent as null so it is cleared. */
function toPatch(values: Values, hasAddress: boolean): ProfilePatch {
  const v = (name: Name, upper = false) => {
    const value = values[name].trim()
    return value === '' ? null : upper ? value.toUpperCase() : value
  }
  const patch: ProfilePatch = {
    buyer: { first_name: v('first_name'), last_name: v('last_name'), email: v('email'), phone: v('phone') },
    address: {
      street_address: v('street_address'),
      city: v('city'),
      region: v('region'),
      postal_code: v('postal_code'),
      country: v('country', true),
    },
    // The market hints follow the address, so they are only ever entered once.
    market: {
      country: v('country', true),
      region: v('region'),
      postal_code: v('postal_code'),
      preferred_currency: v('preferred_currency', true),
      language: v('language'),
    },
  }
  // A backend without the saved-address feature rejects an `address` section.
  if (!hasAddress) delete patch.address
  return patch
}

/** The options, plus the saved value when it is not one of them, so it is never lost. */
function withCurrent(options: [string, string][], current: string): [string, string][] {
  return current && !options.some(([code]) => code === current) ? [[current, current], ...options] : options
}

function Card({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="pf-card">
      <header className="pf-card-head">
        <span className="pf-card-icon">{icon}</span>
        <div>
          <h4>{title}</h4>
          <p>{hint}</p>
        </div>
      </header>
      <div className="pf-grid">{children}</div>
    </section>
  )
}

export function ProfileDrawer({
  open,
  onClose,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  onSaved: (profile: Profile) => void
}) {
  const { username } = useAuth()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [values, setValues] = useState<Values>(EMPTY)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    setSaved(false)
    try {
      const fresh = await api.profile()
      setProfile(fresh)
      setValues(toValues(fresh))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the profile.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const original = useMemo(() => (profile ? toValues(profile) : EMPTY), [profile])
  const dirty = (Object.keys(values) as Name[]).some((name) => values[name] !== original[name])

  const change = (name: Name) => (value: string) => {
    setValues((current) => ({ ...current, [name]: value }))
    setSaved(false)
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      // The server's copy is authoritative, so the form shows what it returned.
      const updated = await api.updateProfile(toPatch(values, Boolean(profile?.address)))
      setProfile(updated)
      setValues(toValues(updated))
      setSaved(true)
      onSaved(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the profile.')
    } finally {
      setSaving(false)
    }
  }

  const busy = loading || saving
  // Until the profile loads, assume the address can be saved; then follow the backend.
  const hasAddress = profile ? Boolean(profile.address) : true
  const name = buyerName(profile?.buyer) ?? username ?? 'Your account'

  const input = (field: Name, label: string, props: { type?: string; placeholder?: string; autoComplete?: string; wide?: boolean; maxLength?: number } = {}) => (
    <label className={`pf-field${props.wide ? ' wide' : ''}`}>
      <span>{label}</span>
      <input
        type={props.type ?? 'text'}
        value={values[field]}
        placeholder={props.placeholder}
        autoComplete={props.autoComplete}
        maxLength={props.maxLength}
        onChange={(event) => change(field)(event.target.value)}
        disabled={busy}
      />
    </label>
  )

  const select = (field: Name, label: string, options: [string, string][], empty: string, wide = false) => (
    <label className={`pf-field${wide ? ' wide' : ''}`}>
      <span>{label}</span>
      <select value={values[field]} onChange={(event) => change(field)(event.target.value)} disabled={busy}>
        <option value="">{empty}</option>
        {withCurrent(options, values[field]).map(([code, text]) => (
          <option key={code} value={code}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="My account"
      subtitle={profile ? `Last updated ${new Date(profile.updated_at).toLocaleString()}` : 'Personal details, address and preferences'}
      footer={
        <>
          <span className="pf-status faint">
            {saved && !dirty ? (
              <>
                <IconCheck size={12} /> All changes saved
              </>
            ) : dirty ? (
              'Unsaved changes'
            ) : null}
          </span>
          <button type="button" className="btn btn-sm btn-ghost" disabled={busy || !dirty} onClick={() => setValues(original)}>
            Discard
          </button>
          <button type="submit" form="profile-form" className="btn btn-sm btn-primary" disabled={busy || !dirty}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </>
      }
    >
      <form id="profile-form" className="pf" onSubmit={(event) => void save(event)}>
        <div className="pf-hero">
          <span className="avatar avatar-lg">{initials(name) || <IconUser size={18} />}</span>
          <div className="pf-hero-text">
            <strong className="truncate">{name}</strong>
            <span className="truncate">{profile?.buyer.email ?? 'Add an email to receive order updates'}</span>
            {username && <span className="pf-username mono">@{username}</span>}
          </div>
        </div>

        {error && <div className="message error">{error}</div>}

        <Card icon={<IconUser size={15} />} title="Personal information" hint="Used for order confirmations and to pre-fill checkout.">
          {input('first_name', 'First name', { autoComplete: 'given-name' })}
          {input('last_name', 'Last name', { autoComplete: 'family-name' })}
          {input('email', 'Email address', { type: 'email', placeholder: 'name@example.com', autoComplete: 'email', wide: true })}
          {input('phone', 'Phone number', { type: 'tel', placeholder: '+1 555 123 4567', autoComplete: 'tel', wide: true })}
        </Card>

        <Card
          icon={<IconMapPin size={15} />}
          title={hasAddress ? 'Default shipping address' : 'Shopping location'}
          hint={
            hasAddress
              ? 'Pre-fills checkout. Country, state and postal code also tell stores which market you shop in.'
              : 'Tells stores which market you shop in, for prices and availability.'
          }
        >
          {hasAddress && input('street_address', 'Street address', { placeholder: 'House number and street', autoComplete: 'street-address', wide: true })}
          {hasAddress && input('city', 'City', { autoComplete: 'address-level2' })}
          {input('region', 'State / province', { placeholder: 'e.g. CA, MH', autoComplete: 'address-level1' })}
          {input('postal_code', 'Postal / ZIP code', { autoComplete: 'postal-code' })}
          {select('country', 'Country', COUNTRIES, 'Select a country')}
        </Card>

        <Card icon={<IconGlobe size={15} />} title="Regional preferences" hint="Hints for prices and language. Stores may still answer in their own currency.">
          {select('preferred_currency', 'Currency', CURRENCIES, 'Store default')}
          {select('language', 'Language', LANGUAGES, 'Browser default')}
        </Card>
      </form>
    </Drawer>
  )
}
