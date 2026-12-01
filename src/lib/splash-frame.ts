export const NATIVE_SPLASH = {
  backgroundColor: '#E7F6F1',
  darkBackgroundColor: '#100E22',
  imageWidth: 200,
  resizeMode: 'contain' as const,
  image: './assets/brand/logo-1024.png',
};

export type SplashResizeMode = 'contain' | 'cover' | 'native';

export type SplashFrame = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * Box of the native splash logo.
 *
 * The iOS storyboard pins a square image view (imageWidth × imageWidth,
 * scaleAspectFit) to the container's centerX and centerY. That container
 * ignores the safe-area guide (`insetsLayoutMarginsFromSafeArea` is NO), so
 * the logo sits on the screen center, not the safe-area center. Android
 * draws the same imageWidth artwork in the middle of the splash icon, which
 * is centered on the screen. Passing safe-area insets must not move it.
 */
export function splashLogoFrame(input: {
  screenWidth: number;
  screenHeight: number;
  imageWidth?: number;
  /** Source width / height. The splash asset is square. */
  aspectRatio?: number;
  resizeMode?: SplashResizeMode;
}): SplashFrame {
  const screenWidth = positive(input.screenWidth);
  const screenHeight = positive(input.screenHeight);
  const imageWidth = positive(input.imageWidth ?? NATIVE_SPLASH.imageWidth);
  const aspect = input.aspectRatio && input.aspectRatio > 0 ? input.aspectRatio : 1;
  const mode = input.resizeMode ?? NATIVE_SPLASH.resizeMode;
  const fitted = fit(imageWidth, aspect, mode);
  return {
    left: (screenWidth - fitted.width) / 2,
    top: (screenHeight - fitted.height) / 2,
    width: fitted.width,
    height: fitted.height,
  };
}

/** Same frame, expressed inside an overlay that may not start at the screen origin. */
export function frameInOverlay(frame: SplashFrame, overlay: { x: number; y: number }): SplashFrame {
  return {
    left: frame.left - overlay.x,
    top: frame.top - overlay.y,
    width: frame.width,
    height: frame.height,
  };
}

export function splashBackground(scheme: string | null | undefined): string {
  return scheme === 'dark' ? NATIVE_SPLASH.darkBackgroundColor : NATIVE_SPLASH.backgroundColor;
}

function fit(imageWidth: number, aspect: number, mode: SplashResizeMode): { width: number; height: number } {
  if (mode === 'cover') {
    return aspect >= 1
      ? { width: imageWidth * aspect, height: imageWidth }
      : { width: imageWidth, height: imageWidth / aspect };
  }
  // contain and native both live in the square imageWidth box; contain fits the asset inside it.
  return aspect >= 1
    ? { width: imageWidth, height: imageWidth / aspect }
    : { width: imageWidth * aspect, height: imageWidth };
}

function positive(value: number) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}
