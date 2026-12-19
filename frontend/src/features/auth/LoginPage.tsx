import { zodResolver } from '@hookform/resolvers/zod';
import { loginBodySchema, type LoginBody } from '@shared';
import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { ApiError, api, setAccessToken, type SessionUser } from '../../lib/api';
import { useAuth } from '../../app/AuthContext';

const demos = [
  { role: 'Owner', email: 'owner@dsm.test', password: 'Owner@123', scope: 'All branches' },
  { role: 'Bhopal manager', email: 'bpl.manager@dsm.test', password: 'Manager@123', scope: 'Bhopal' },
  { role: 'Bhopal cashier', email: 'bpl.cashier@dsm.test', password: 'Cashier@123', scope: 'Bhopal' },
  { role: 'Warehouse', email: 'store@dsm.test', password: 'Store@123', scope: 'Bhopal' },
  { role: 'Accountant', email: 'accounts@dsm.test', password: 'Accounts@123', scope: 'All branches' },
];

const DEVICE_KEY = 'dsm.counter.deviceId';

export function LoginPage() {
  const { user, setUser } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState<string | null>(null);
  const [pinMode, setPinMode] = useState(false);
  const [deviceId, setDeviceId] = useState(() => localStorage.getItem(DEVICE_KEY) ?? '');
  const [pin, setPin] = useState('');
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginBody>({ resolver: zodResolver(loginBodySchema) });

  if (user) return <Navigate to="/" replace />;

  async function signIn(values: LoginBody) {
    setFormError(null);
    try {
      const result = await api<{ accessToken: string; user: SessionUser }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setAccessToken(result.accessToken);
      setUser(result.user);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not reach the server. Check that it is running and try again.');
    } finally {
      setDemoBusy(null);
    }
  }

  const onSubmit = handleSubmit(signIn);

  async function signInWithPin(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const saved = deviceId.trim();
    if (!saved) {
      setFormError('Set this counter’s device id once. The Bhopal counter is bpl-counter-1.');
      return;
    }
    if (!/^\d{4,6}$/.test(pin)) {
      setFormError('Enter the 4-digit PIN.');
      return;
    }
    localStorage.setItem(DEVICE_KEY, saved);
    try {
      const result = await api<{ accessToken: string; user: SessionUser }>('/api/v1/auth/pin', {
        method: 'POST',
        body: JSON.stringify({ deviceId: saved, pin }),
      });
      setAccessToken(result.accessToken);
      setUser(result.user);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not reach the server. Check that it is running and try again.');
    }
  }

  return (
    <main className="grid min-h-screen bg-canvas lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-navy lg:flex lg:flex-col lg:justify-between">
        <img src="/dsm-hero-retail.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-45" />
        <div className="absolute inset-0 bg-gradient-to-t from-navy via-navy/80 to-navy/50" />
        <div className="relative flex h-full flex-col justify-between px-12 py-10 text-white">
          <img src="/dsm-electro.png" alt="DSM Electro" className="h-14 w-auto rounded-xl bg-white px-3 py-1.5 object-contain" />
          <div>
            <h1 className="max-w-md text-4xl font-extrabold leading-tight tracking-tight">Billing, stock and GST for every branch.</h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/75">
              One product, one QR, one set of books. Bhopal, Indore and Nagpur sign in here.
            </p>
            <div className="mt-8 grid max-w-md grid-cols-3 gap-3">
              <div className="rounded-xl border border-white/10 bg-white/10 px-3 py-3 backdrop-blur-sm">
                <p className="text-2xl font-bold">3</p>
                <p className="text-xs text-white/65">Branches</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/10 px-3 py-3 backdrop-blur-sm">
                <p className="text-2xl font-bold">GST</p>
                <p className="text-xs text-white/65">Ready bills</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/10 px-3 py-3 backdrop-blur-sm">
                <p className="text-2xl font-bold">QR</p>
                <p className="text-xs text-white/65">Per SKU</p>
              </div>
            </div>
          </div>
          <p className="text-sm text-white/50">India · INR · Financial year April–March</p>
        </div>
      </section>
      <section className="flex max-h-screen items-start justify-center overflow-y-auto px-6 py-8">
        <form onSubmit={pinMode ? signInWithPin : onSubmit} className="surface w-full max-w-md p-7" noValidate>
          <img src="/dsm-electro.png" alt="DSM Electro" className="mb-3 h-12 w-auto rounded-xl bg-navy px-2 py-1 object-contain" />
          <h2 className="mt-2 text-2xl font-extrabold text-ink">Sign in</h2>
          <p className="mt-1 text-sm text-mute">Use the email or phone your administrator gave you.</p>

          {pinMode ? (
            <>
              <label className="mt-8 block text-sm font-medium" htmlFor="deviceId">This counter</label>
              <input
                id="deviceId"
                className="mt-1 w-full min-h-12 rounded-md border border-line bg-white px-3 text-base"
                value={deviceId}
                placeholder="bpl-counter-1"
                onChange={(event) => setDeviceId(event.target.value)}
              />
              <label className="mt-4 block text-sm font-medium" htmlFor="pin">PIN</label>
              <input
                id="pin"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                className="mt-1 w-full min-h-12 rounded-md border border-line bg-white px-3 text-base tracking-widest"
                value={pin}
                onChange={(event) => setPin(event.target.value)}
              />
            </>
          ) : null}
          {!pinMode ? (
          <>
          <label className="mt-8 block text-sm font-medium" htmlFor="emailOrPhone">
            Email or phone
          </label>
          <input
            id="emailOrPhone"
            autoComplete="username"
            autoFocus
            className="mt-1 w-full min-h-12 rounded-md border border-line bg-white px-3 text-base"
            {...register('emailOrPhone')}
          />
          {errors.emailOrPhone ? <p className="mt-1 text-sm text-danger">{errors.emailOrPhone.message}</p> : null}

          <label className="mt-4 block text-sm font-medium" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            className="mt-1 w-full min-h-12 rounded-md border border-line bg-white px-3 text-base"
            {...register('password')}
          />
          {errors.password ? <p className="mt-1 text-sm text-danger">{errors.password.message}</p> : null}
          </>
          ) : null}

          {formError ? (
            <p className="mt-4 text-sm text-danger" role="alert">
              {formError}
            </p>
          ) : null}

          <Button type="submit" variant="orange" className="mt-6 w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in…' : pinMode ? 'Sign in with PIN' : 'Sign in'}
          </Button>
          <button type="button" className="mt-3 w-full text-sm font-semibold text-orangeDark" onClick={() => { setPinMode((value) => !value); setFormError(null); }}>
            {pinMode ? 'Use email and password' : 'Cashier PIN on this counter'}
          </button>
          {import.meta.env.DEV && (<>
          <div className="mt-6 border-t border-line pt-4">
            <p className="text-sm font-semibold text-ink">Demo accounts</p>
            <p className="mt-1 text-xs text-mute">Click a role to fill it and sign in.</p>
            <ul className="mt-3 grid gap-2">
              {demos.map((demo) => (
                <li key={demo.email}>
                  <button
                    type="button"
                    disabled={isSubmitting || demoBusy !== null}
                    onClick={() => {
                      setFormError(null);
                      setValue('emailOrPhone', demo.email);
                      setValue('password', demo.password);
                      setDemoBusy(demo.email);
                      void signIn({ emailOrPhone: demo.email, password: demo.password });
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-[10px] border border-line bg-white px-3 py-2 text-left transition hover:border-orange/50 hover:bg-orange/[0.03] disabled:opacity-60"
                  >
                    <span>
                      <span className="block text-sm font-semibold">{demo.role}</span>
                      <span className="block font-mono text-xs text-mute">{demo.email}</span>
                    </span>
                    <span className="text-right">
                      <span className="block font-mono text-xs">{demo.password}</span>
                      <span className="block text-[11px] text-mute">{demoBusy === demo.email ? 'Signing in…' : demo.scope}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-4 text-sm text-ink/60">A cashier on bpl-counter-1 signs in with PIN 1234.</p>
          </>)}
        </form>
      </section>
    </main>
  );
}
