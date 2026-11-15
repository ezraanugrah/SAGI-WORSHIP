import { t } from "../i18n";
import {
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  backgroundBrightness,
  dimForBrightness,
} from "../themes/models";

/**
 * "Kecerahan latar": how bright a picture/video background shows on Live
 * Output and the projector. 100% = as imported; below darkens it (so text
 * stands out), above brightens it. Works on the background's `dim` value.
 */
export function BrightnessSlider({
  dim,
  disabled,
  onChange,
}: {
  dim: number;
  disabled?: boolean;
  onChange: (dim: number) => void;
}) {
  const percent = backgroundBrightness(dim);
  return (
    <div className="brightness-slider">
      <span className="brightness-slider-head">
        {t("Kecerahan latar")}
        <output data-testid="background-brightness">{percent}%</output>
      </span>
      <span className="brightness-slider-row">
        <input
          aria-label="Kecerahan latar"
          type="range"
          min={BRIGHTNESS_MIN}
          max={BRIGHTNESS_MAX}
          step={5}
          value={percent}
          disabled={disabled}
          onChange={(e) => onChange(dimForBrightness(Number(e.target.value)))}
        />
        <button
          type="button"
          className="text-button"
          disabled={disabled || percent === 100}
          onClick={() => onChange(0)}
        >
          {t("Asli")}
        </button>
      </span>
      <small className="field-help">
        {t("100% = sesuai gambar asli · di atas 100% lebih terang")}
      </small>
    </div>
  );
}
