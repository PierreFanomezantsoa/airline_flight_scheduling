import { useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, Mail, Save, UserRound } from 'lucide-react';
import {
  updateOwnProfile,
  type PublicUser,
} from '../Api/apiService';

interface ProfileSettingsPageProps {
  user: Pick<PublicUser, 'userName' | 'email'>;
  onBack: () => void;
  onUserUpdated: (user: PublicUser) => void;
}

export default function ProfileSettingsPage({
  user,
  onBack,
  onUserUpdated,
}: ProfileSettingsPageProps) {
  const [userName, setUserName] = useState(user.userName);
  const [email, setEmail] = useState(user.email);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const requiresCurrentPassword =
    Boolean(newPassword) || email.trim().toLowerCase() !== user.email.toLowerCase();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (requiresCurrentPassword && !currentPassword) {
      setError('Saisissez votre mot de passe actuel pour modifier l’e-mail ou le mot de passe.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('La confirmation du nouveau mot de passe ne correspond pas.');
      return;
    }

    setIsSaving(true);
    try {
      const updatedUser = await updateOwnProfile({
        email,
        userName,
        ...(requiresCurrentPassword ? { currentPassword } : {}),
        ...(newPassword ? { newPassword } : {}),
      });
      onUserUpdated(updatedUser);
      setUserName(updatedUser.userName);
      setEmail(updatedUser.email);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setSuccess('Votre profil a été mis à jour.');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'La mise à jour du profil a échoué.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6 lg:p-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Retour au tableau de bord
      </button>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="border-b border-slate-100 bg-slate-50/70 px-5 py-5 sm:px-7">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <UserRound className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Paramètres du profil</h2>
              <p className="mt-1 text-sm text-slate-500">
                Modifiez vos informations personnelles et votre mot de passe.
              </p>
            </div>
          </div>
        </header>

        <form onSubmit={handleSubmit} className="space-y-7 p-5 sm:p-7">
          <section className="space-y-4">
            <h3 className="text-sm font-bold text-slate-800">Informations personnelles</h3>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">Nom complet</span>
              <span className="relative block">
                <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  maxLength={150}
                  value={userName}
                  onChange={(event) => setUserName(event.target.value)}
                  autoComplete="name"
                  className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">Adresse e-mail</span>
              <span className="relative block">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </span>
            </label>
          </section>

          <section className="space-y-4 border-t border-slate-100 pt-6">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-500" />
              <h3 className="text-sm font-bold text-slate-800">Changer le mot de passe</h3>
            </div>
            <p className="text-xs text-slate-500">
              Laissez ces champs vides si vous ne souhaitez pas le modifier.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="current-password" className="text-sm font-medium text-slate-700">
                  Mot de passe actuel
                </label>
                <span className="relative block">
                  <input
                    id="current-password"
                    type={showCurrentPassword ? 'text' : 'password'}
                    required={requiresCurrentPassword}
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    autoComplete="current-password"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-10 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  />
                  <button
                    type="button"
                    aria-label={showCurrentPassword ? 'Masquer le mot de passe actuel' : 'Afficher le mot de passe actuel'}
                    aria-pressed={showCurrentPassword}
                    onClick={() => setShowCurrentPassword((visible) => !visible)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 transition hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </span>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="new-password" className="text-sm font-medium text-slate-700">
                  Nouveau mot de passe
                </label>
                <span className="relative block">
                  <input
                    id="new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    minLength={8}
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    autoComplete="new-password"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-10 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  />
                  <button
                    type="button"
                    aria-label={showNewPassword ? 'Masquer le nouveau mot de passe' : 'Afficher le nouveau mot de passe'}
                    aria-pressed={showNewPassword}
                    onClick={() => setShowNewPassword((visible) => !visible)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 transition hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </span>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="confirm-new-password" className="text-sm font-medium text-slate-700">
                  Confirmer le nouveau mot de passe
                </label>
                <span className="relative block">
                  <input
                    id="confirm-new-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    minLength={8}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-10 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? 'Masquer la confirmation du mot de passe' : 'Afficher la confirmation du mot de passe'}
                    aria-pressed={showConfirmPassword}
                    onClick={() => setShowConfirmPassword((visible) => !visible)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 transition hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </span>
              </div>
            </div>
          </section>

          {error && (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
              {error}
            </p>
          )}
          {success && (
            <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-700">
              {success}
            </p>
          )}

          <div className="flex justify-end border-t border-slate-100 pt-5">
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {isSaving ? 'Enregistrement…' : 'Enregistrer les modifications'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
