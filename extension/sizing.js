// CSS pixels in the player. Use a 20px reference only outside a video.
function ccSizes(width) {
  const translation=width>0 ? Math.min(36,Math.max(16,width*.024)) : 20;
  // Round independently so the translation's rounding cannot affect the source.
  return {translation:Math.round(translation),source:Math.round(Math.max(12,translation*.65))};
}
