'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { BellOff, Check, CheckCheck, Search, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { apiRequest } from './api-client';

/**
 * Small client controls shared by the worklist pages.
 *
 * Filtering happens through the URL, not local state: a filtered worklist can
 * be bookmarked, shared with a colleague, and survives a page refresh. The
 * server re-reads the parameters on every render, so the filters are also
 * enforced server-side rather than being a display-only convenience.
 */

/** Push a new query string, preserving the parameters we are not changing. */
function useSearchParamNavigation() {
  const router = useRouter();
  return React.useCallback(
    (changes: Record<string, string | null>) => {
      const params = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === '') params.delete(key);
        else params.set(key, value);
      }
      const query = params.toString();
      router.push(query ? `${window.location.pathname}?${query}` : window.location.pathname);
    },
    [router],
  );
}

export function SearchForm({
  paramName = 'q',
  placeholder = 'Search',
  defaultValue = '',
  label = 'Search',
  className,
}: {
  paramName?: string;
  placeholder?: string;
  defaultValue?: string;
  label?: string;
  className?: string;
}) {
  const navigate = useSearchParamNavigation();
  const [value, setValue] = React.useState(defaultValue);

  return (
    <form
      className={className}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        navigate({ [paramName]: value.trim() || null });
      }}
    >
      <label className="sr-only" htmlFor={`search-${paramName}`}>
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-48">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            id={`search-${paramName}`}
            name={paramName}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={placeholder}
            className="pl-9"
            autoComplete="off"
          />
        </div>
        <Button type="submit" variant="outline" size="sm">
          <Search className="size-3.5" aria-hidden />
          Search
        </Button>
        {defaultValue ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setValue('');
              navigate({ [paramName]: null });
            }}
          >
            <X className="size-3.5" aria-hidden />
            Clear
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function FilterSelect({
  paramName,
  value,
  options,
  label,
  allLabel = 'All',
  className,
}: {
  paramName: string;
  value: string;
  options: { value: string; label: string }[];
  label: string;
  allLabel?: string;
  className?: string;
}) {
  const navigate = useSearchParamNavigation();
  return (
    <div className={className}>
      <label className="sr-only" htmlFor={`filter-${paramName}`}>
        {label}
      </label>
      <Select
        id={`filter-${paramName}`}
        value={value}
        onChange={(event) => navigate({ [paramName]: event.target.value || null })}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

// ----------------------------------------------------------- notifications --

export function MarkAllReadButton({ unreadCount }: { unreadCount: number }) {
  const router = useRouter();
  const { success, error } = useToast();
  const [pending, setPending] = React.useState(false);

  return (
    <Button
      size="sm"
      variant="outline"
      loading={pending}
      disabled={unreadCount === 0}
      onClick={async () => {
        setPending(true);
        const result = await apiRequest<{ markedRead: number }>('/api/notifications', {
          method: 'POST',
          body: JSON.stringify({ markAllRead: true }),
        });
        setPending(false);
        if (!result.ok) {
          error('Could not mark notifications as read', result.message);
          return;
        }
        success(
          'Notifications marked as read',
          result.data.markedRead === 0
            ? 'Nothing was unread.'
            : `${result.data.markedRead} notification${result.data.markedRead === 1 ? '' : 's'} marked as read. Shared role broadcasts are not affected.`,
        );
        router.refresh();
      }}
    >
      <CheckCheck className="size-3.5" />
      Mark all as read
    </Button>
  );
}

export function NotificationReadToggle({ id, isRead }: { id: string; isRead: boolean }) {
  const router = useRouter();
  const { error } = useToast();
  const [pending, setPending] = React.useState(false);
  const label = isRead ? 'Mark unread' : 'Mark read';

  return (
    <Button
      size="icon-sm"
      variant="ghost"
      loading={pending}
      aria-label={label}
      title={label}
      onClick={async () => {
        setPending(true);
        const result = await apiRequest(`/api/notifications/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isRead: !isRead }),
        });
        setPending(false);
        if (!result.ok) {
          error('Could not update the notification', result.message);
          return;
        }
        router.refresh();
      }}
    >
      {!pending ? (
        isRead ? (
          <Undo2 className="size-3.5" aria-hidden />
        ) : (
          <Check className="size-3.5" aria-hidden />
        )
      ) : null}
    </Button>
  );
}

/** Shown where a list is empty because of filters rather than because there is no data. */
export function ClearFiltersButton({ className }: { className?: string }) {
  const router = useRouter();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={className}
      onClick={() => router.push(window.location.pathname)}
    >
      <BellOff className="size-3.5" />
      Clear filters
    </Button>
  );
}
