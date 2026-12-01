import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { frameInOverlay, NATIVE_SPLASH, splashBackground, splashLogoFrame } from './splash-frame';

describe('native splash frame', () => {
  it('uses the same background, asset, size, and resizeMode as the shipped splash plugin', () => {
    const app = JSON.parse(readFileSync(path.resolve(__dirname, '../../app.json'), 'utf8')) as {
      expo: { plugins: unknown[] };
    };
    const entry = app.expo.plugins.find(
      (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
    ) as [string, Record<string, unknown>] | undefined;
    expect(entry?.[1]).toMatchObject({
      backgroundColor: NATIVE_SPLASH.backgroundColor,
      image: NATIVE_SPLASH.image,
      imageWidth: NATIVE_SPLASH.imageWidth,
      resizeMode: NATIVE_SPLASH.resizeMode,
      dark: { backgroundColor: NATIVE_SPLASH.darkBackgroundColor, image: NATIVE_SPLASH.image },
    });
  });

  it('centers a 200pt square logo on the full screen with contain', () => {
    const frame = splashLogoFrame({ screenWidth: 390, screenHeight: 844 });
    expect(frame).toEqual({ left: 95, top: 322, width: 200, height: 200 });
    expect(frame.left + frame.width / 2).toBe(195);
    expect(frame.top + frame.height / 2).toBe(422);
  });

  it('keeps the logo on the screen center when the root view starts below the status bar', () => {
    const frame = splashLogoFrame({ screenWidth: 390, screenHeight: 844 });
    const placed = frameInOverlay(frame, { x: 0, y: 59 });
    expect(placed.top + 59 + placed.height / 2).toBe(422);
    expect(placed.left + placed.width / 2).toBe(195);
  });

  it('fits a wide asset inside the imageWidth box and a tall asset the other way', () => {
    expect(splashLogoFrame({ screenWidth: 400, screenHeight: 800, imageWidth: 200, aspectRatio: 2 })).toEqual({
      left: 100,
      top: 350,
      width: 200,
      height: 100,
    });
    expect(
      splashLogoFrame({
        screenWidth: 400,
        screenHeight: 800,
        imageWidth: 200,
        aspectRatio: 0.5,
        resizeMode: 'contain',
      }),
    ).toEqual({ left: 150, top: 300, width: 100, height: 200 });
  });

  it('covers the square box without moving the center', () => {
    const frame = splashLogoFrame({
      screenWidth: 400,
      screenHeight: 800,
      imageWidth: 200,
      aspectRatio: 2,
      resizeMode: 'cover',
    });
    expect(frame.width).toBe(400);
    expect(frame.height).toBe(200);
    expect(frame.left + frame.width / 2).toBe(200);
    expect(frame.top + frame.height / 2).toBe(400);
  });

  it('picks the dark splash color only for a dark scheme', () => {
    expect(splashBackground('light')).toBe('#E7F6F1');
    expect(splashBackground(null)).toBe('#E7F6F1');
    expect(splashBackground('dark')).toBe('#100E22');
  });
});
