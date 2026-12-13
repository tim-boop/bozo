/* Screenshot-only splash: the README images are of screens, not the cold-start
 * animation. Removing it also makes the first paint deterministic. */

export function SplashOverlay(_props: { ready: boolean; onFinish: () => void }): null {
  return null;
}
