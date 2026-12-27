import { describe, expect, it } from 'vitest';
import { resolveAssetUrl } from '../src/lib/assetUrl';

describe('resolveAssetUrl', () => {
  it('returns undefined for empty or undefined input', () => {
    expect(resolveAssetUrl(undefined)).toBeUndefined();
    expect(resolveAssetUrl('')).toBeUndefined();
    expect(resolveAssetUrl('   ')).toBeUndefined();
  });

  it('resolves root-relative image and audio URLs under relative base "./"', () => {
    expect(resolveAssetUrl('/images/part1/p1_01.png', './')).toBe('./images/part1/p1_01.png');
    expect(resolveAssetUrl('/audio/p1/p1_d01.mp3', './')).toBe('./audio/p1/p1_d01.mp3');
  });

  it('resolves root-relative URLs under GitHub Pages subpath "/toeic-700-studio/"', () => {
    expect(resolveAssetUrl('/images/part1/p1_01.png', '/toeic-700-studio/')).toBe(
      '/toeic-700-studio/images/part1/p1_01.png',
    );
    expect(resolveAssetUrl('/audio/p2/p2_d01_t0.mp3', '/toeic-700-studio')).toBe(
      '/toeic-700-studio/audio/p2/p2_d01_t0.mp3',
    );
  });

  it('resolves root-relative URLs under root base "/"', () => {
    expect(resolveAssetUrl('/images/part1/p1_01.png', '/')).toBe('/images/part1/p1_01.png');
    expect(resolveAssetUrl('/audio/p1/p1_d01.mp3', '/')).toBe('/audio/p1/p1_d01.mp3');
  });

  it('resolves relative non-slash paths cleanly against base', () => {
    expect(resolveAssetUrl('images/part1/p1_01.png', './')).toBe('./images/part1/p1_01.png');
    expect(resolveAssetUrl('./images/part1/p1_01.png', '/toeic-700-studio/')).toBe(
      '/toeic-700-studio/images/part1/p1_01.png',
    );
    expect(resolveAssetUrl('audio/p1/p1_d01.mp3', '/')).toBe('/audio/p1/p1_d01.mp3');
  });

  it('leaves API, absolute HTTP(S), protocol-relative, data, and blob URLs untouched', () => {
    const untouched = [
      '/api/packs/my-pack/media/audio.mp3',
      'https://example.com/image.png',
      'http://192.168.1.5:5173/audio/clip.mp3',
      '//cdn.example.com/clip.mp3',
      'data:image/png;base64,iVBORw0KGgo=',
      'blob:https://iris126-vne.github.io/550e8400-e29b-41d4-a716-446655440000',
    ];

    for (const url of untouched) {
      expect(resolveAssetUrl(url, './')).toBe(url);
      expect(resolveAssetUrl(url, '/toeic-700-studio/')).toBe(url);
      expect(resolveAssetUrl(url, '/')).toBe(url);
    }
  });
});
