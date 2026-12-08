import React, { useState } from 'react';
import { CalendarClock, Sparkles } from 'lucide-react';
import { ConnectionBadge } from '../../components/queue/ConnectionBadge';
import { QueueListItem } from '../../components/queue/QueueListItem';
import { StatusBadge } from '../../components/queue/StatusBadge';
import { TokenChip } from '../../components/queue/TokenChip';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Dialog } from '../../components/ui/dialog';
import { EmptyState } from '../../components/ui/empty-state';
import { Input } from '../../components/ui/input';
import { QueueListSkeleton, Skeleton } from '../../components/ui/skeleton';
import { Toast } from '../../components/ui/toast';
import { QUEUEPULSE_TOKENS } from '../../design/tokens';

export function ComponentsGalleryScreen() {
  const [sampleInput, setSampleInput] = useState('Ahsan Habib');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [showToast, setShowToast] = useState(true);
  const [actionNote, setActionNote] = useState<string | null>(null);

  return (
    <main className="mx-auto max-w-[1160px] px-4 py-6 sm:px-6 sm:py-10 space-y-8">
      <header className="space-y-2 border-b border-slate-200 pb-6">
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
          Development UI Gallery · Blocked in Production
        </p>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          QueuePulse Design System &amp; Component States
        </h1>
        <p className="max-w-2xl text-sm text-slate-600">
          Reusable WCAG AA primitives for Bangla (<span className="font-bengali">বাংলা</span>) and English chamber workflows. Minimum touch height is 48px, radius is 12px, and amber ({QUEUEPULSE_TOKENS.colors.servingAccent}) is strictly reserved for serving / your-turn states.
        </p>
      </header>

      {/* Color & Typography Tokens */}
      <section aria-labelledby="tokens-heading" className="space-y-4">
        <h2 id="tokens-heading" className="font-display text-lg font-semibold text-slate-900">
          1. Color Palette &amp; Typography
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="pt-5 space-y-2">
              <div className="h-12 w-full rounded-xl bg-[#0F766E] flex items-center px-3 text-xs font-semibold text-white">
                Primary Teal #0F766E
              </div>
              <p className="text-xs text-slate-600">Primary CTAs, focus rings, brand accents (5.47:1 AA).</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5 space-y-2">
              <div className="h-12 w-full rounded-xl border border-[#D97706] bg-[#FFFBEB] flex items-center px-3 text-xs font-semibold text-[#92400E]">
                Serving Amber #D97706
              </div>
              <p className="text-xs text-slate-600">Reserved exclusively for Now Serving &amp; Your Turn.</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5 space-y-2">
              <div className="h-12 w-full rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] flex items-center px-3 text-xs font-semibold text-[#15803D]">
                Open / Completed #15803D
              </div>
              <p className="text-xs text-slate-600">Queue open, completed, and live connection badges.</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5 space-y-2">
              <div className="h-12 w-full rounded-xl border border-[#FECACA] bg-[#FEF2F2] flex items-center px-3 text-xs font-semibold text-[#991B1B]">
                Closed / Error #991B1B
              </div>
              <p className="text-xs text-slate-600">Closed session, cancelled token, destructive actions.</p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="pt-5 grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-xs font-medium text-slate-600">English UI (Inter)</p>
              <p className="mt-1 font-display text-lg font-semibold text-slate-900">
                Dr. Karim Chamber — Evening
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-600">Bangla UI (Hind Siliguri)</p>
              <p className="mt-1 font-bengali text-lg font-semibold text-slate-900">
                ডা. করিম চেম্বার — সিরিয়াল চলছে
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-600">Tabular Numbers (JetBrains Mono)</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                #014 · 12–18 min
              </p>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Buttons */}
      <section aria-labelledby="buttons-heading" className="space-y-4">
        <h2 id="buttons-heading" className="font-display text-lg font-semibold text-slate-900">
          2. Buttons (All &ge; 48px Touch Target)
        </h2>
        <Card>
          <CardContent className="pt-5 flex flex-wrap items-center gap-3">
            <Button variant="default">Primary Action</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Close Session</Button>
            <Button loading>Issuing Token...</Button>
            <Button disabled>Disabled</Button>
          </CardContent>
        </Card>
      </section>

      {/* Inputs */}
      <section aria-labelledby="inputs-heading" className="space-y-4">
        <h2 id="inputs-heading" className="font-display text-lg font-semibold text-slate-900">
          3. Inputs (Label + Hint + Error)
        </h2>
        <Card>
          <CardContent className="pt-5 grid gap-5 sm:grid-cols-3">
            <Input
              label="Patient Name (Optional)"
              placeholder="e.g. Rahim Uddin"
              hint="Displayed only on the receptionist console."
              value={sampleInput}
              onChange={(e) => setSampleInput(e.target.value)}
            />
            <Input
              label="Slip Code"
              defaultValue="bad-code"
              error="Enter a valid 32-character slip code."
            />
            <Input
              label="Chamber Slug"
              defaultValue="dr-karim-dhaka"
              disabled
              hint="Locked after chamber creation."
            />
          </CardContent>
        </Card>
      </section>

      {/* Badges & Token Chips */}
      <section aria-labelledby="badges-heading" className="space-y-4">
        <h2 id="badges-heading" className="font-display text-lg font-semibold text-slate-900">
          4. StatusBadge, ConnectionBadge &amp; TokenChip
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>StatusBadge (9 States)</CardTitle>
              <CardDescription>Icon paired with text label in every state.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2.5">
              <StatusBadge status="open" />
              <StatusBadge status="paused" />
              <StatusBadge status="closed" />
              <StatusBadge status="waiting" />
              <StatusBadge status="serving" />
              <StatusBadge status="your-turn" />
              <StatusBadge status="completed" />
              <StatusBadge status="skipped" />
              <StatusBadge status="cancelled" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>ConnectionBadge &amp; TokenChip</CardTitle>
              <CardDescription>Connection states and tabular serial chips (EN &amp; বাংলা).</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2.5">
                <ConnectionBadge state="live" />
                <ConnectionBadge state="reconnecting" />
                <ConnectionBadge state="polling" />
                <ConnectionBadge state="offline" />
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <TokenChip tokenNumber={8} variant="default" />
                <TokenChip tokenNumber={14} variant="primary" />
                <TokenChip tokenNumber={12} variant="serving" />
                <TokenChip tokenNumber={12} variant="your-turn" locale="bn" />
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* QueueListItem */}
      <section aria-labelledby="list-heading" className="space-y-4">
        <h2 id="list-heading" className="font-display text-lg font-semibold text-slate-900">
          5. QueueListItem
        </h2>
        <div className="space-y-3">
          <QueueListItem
            tokenNumber={12}
            label="Nusrat Jahan"
            status="serving"
            metaText="Called 2 min ago"
            primaryActionLabel="Complete & Next"
            onPrimaryAction={() => setActionNote('Completed token #12')}
            secondaryActionLabel="Skip"
            onSecondaryAction={() => setActionNote('Skipped token #12')}
          />
          <QueueListItem
            tokenNumber={13}
            label="Walk-in patient"
            status="waiting"
            metaText="Est. 8–14 min"
            primaryActionLabel="Cancel"
            onPrimaryAction={() => setActionNote('Cancelled token #13')}
          />
          <QueueListItem
            tokenNumber={9}
            label="Tariqul Islam"
            status="skipped"
            metaText="Skipped at 6:15 PM"
            primaryActionLabel="Recall"
            onPrimaryAction={() => setActionNote('Recalled token #9')}
          />
        </div>
        {actionNote ? (
          <p className="text-xs font-medium text-[#0F766E]" role="status">
            Demo callback: {actionNote}
          </p>
        ) : null}
      </section>

      {/* Dialog & Toasts */}
      <section aria-labelledby="overlays-heading" className="space-y-4">
        <h2 id="overlays-heading" className="font-display text-lg font-semibold text-slate-900">
          6. Dialog &amp; Toasts
        </h2>
        <Card>
          <CardContent className="pt-5 space-y-4">
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => setDialogOpen(true)}>Open Confirmation Dialog</Button>
              {!showToast ? (
                <Button variant="outline" onClick={() => setShowToast(true)}>
                  Restore Dismissible Toast
                </Button>
              ) : null}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {showToast ? (
                <Toast
                  variant="info"
                  title="Queue session opened"
                  description="New slips can now be issued for Evening Chamber."
                  onDismiss={() => setShowToast(false)}
                />
              ) : null}
              <Toast
                variant="success"
                title="Token #15 issued"
                description="Printable QR slip ready for walk-in patient."
              />
              <Toast
                variant="your-turn"
                title="Your turn — please enter Chamber 1"
                description="Token #12 is now serving."
              />
              <Toast
                variant="error"
                title="Session paused or offline"
                description="Reconnecting automatically to live queue updates."
              />
            </div>
          </CardContent>
        </Card>

        <Dialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          title="Close evening queue session?"
          description="Remaining waiting tokens will be marked closed. QR links remain viewable for 12 hours."
          footer={
            <>
              <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                Keep Open
              </Button>
              <Button variant="destructive" onClick={() => setDialogOpen(false)}>
                Confirm Close
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700">
            This confirmation modal supports Escape key dismissal, backdrop click, and accessible ARIA attributes.
          </p>
        </Dialog>
      </section>

      {/* EmptyState & Skeleton */}
      <section aria-labelledby="states-heading" className="space-y-4">
        <h2 id="states-heading" className="font-display text-lg font-semibold text-slate-900">
          7. EmptyState &amp; Skeleton Loaders
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <EmptyState
            icon={CalendarClock}
            title="No waiting tokens yet"
            description="Open a queue session and issue the first walk-in slip to begin tracking wait ranges."
            actionLabel="Issue Sample Token"
            onAction={() => setActionNote('Triggered EmptyState action')}
          />

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <span>Queue Skeleton State</span>
              </CardTitle>
              <CardDescription>Used during initial API hydration without layout shift.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Skeleton className="h-5 w-40" />
              <QueueListSkeleton rows={2} />
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
