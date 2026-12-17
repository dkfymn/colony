import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import { Composer } from "./Composer";
import { BrandMark } from "./BrandMark";

export function Welcome() {
  const welcomeGreeting = useStore((s) => s.welcomeGreeting);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[768px] flex-col items-center justify-center px-6 py-12">
        <BrandMark size={38} />

        {/* Kebijakan headline: selama belum ada teks greeting yang berhasil
            diambil, headline tetap Connecting. Kegagalan greeting (termasuk
            teks kosong) tidak menampilkan Offline/Retry di sini.
            Teks yang sempat ready
            dipertahankan ditampilkan apa adanya. */}
        {welcomeGreeting.text ? (
          <h1 className="mt-4 text-center font-display text-[32px] font-normal leading-[40px] tracking-[-0.01em] text-ink">
            {welcomeGreeting.text}
          </h1>
        ) : (
          <h1 className="mt-4 text-center font-display text-[32px] font-normal leading-[40px] tracking-[-0.01em] text-ink3">
            {t.welcome.connectingRouter}
          </h1>
        )}

        <div className="mt-6 w-full">
          {/* Chip proyek dirender Composer (showProjectChips) supaya sejajar
              satu baris dengan pill No Project. */}
          <Composer showProjectChips />
        </div>
      </div>
    </div>
  );
}
