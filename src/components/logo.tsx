/* eslint-disable @next/next/no-img-element */

/**
 * The Silver Touch group logo (files in public/brand). White on the green surfaces, full colour on light ones.
 * Horizontal logo is 1157 × 202; stacked is 516 × 335.
 */
export function Logo({
  tone = 'colour',
  layout = 'horizontal',
  className = 'h-7 w-auto',
}: {
  tone?: 'colour' | 'white' | 'black';
  layout?: 'horizontal' | 'stacked';
  className?: string;
}) {
  const file =
    layout === 'stacked'
      ? `silver-touch-stacked-${tone === 'black' ? 'colour' : tone}`
      : `silver-touch-horizontal-${tone}`;
  return (
    <img
      src={`/brand/${file}.svg`}
      alt="Silver Touch"
      width={layout === 'stacked' ? 516 : 1157}
      height={layout === 'stacked' ? 335 : 202}
      className={className}
      draggable={false}
    />
  );
}
