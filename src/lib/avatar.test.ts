import { describe, it, expect } from 'vitest';
import { smallPhotoUrl } from './avatar';

describe('smallPhotoUrl', () => {
  it('asks Google for a small square picture', () => {
    expect(smallPhotoUrl('https://lh3.googleusercontent.com/a/ACg8ocKxyz=s96-c'))
      .toBe('https://lh3.googleusercontent.com/a/ACg8ocKxyz=s64-c');
    expect(smallPhotoUrl('https://lh3.googleusercontent.com/a/ACg8ocKxyz'))
      .toBe('https://lh3.googleusercontent.com/a/ACg8ocKxyz=s64-c');
    expect(smallPhotoUrl('https://lh3.googleusercontent.com/a-/AOh14Gh=s96-c-k-no', 32))
      .toBe('https://lh3.googleusercontent.com/a-/AOh14Gh=s32-c');
  });

  it('handles the older format with the size in the path', () => {
    expect(smallPhotoUrl('https://lh5.googleusercontent.com/-abc/AAAA/BBBB/s96-c/photo.jpg'))
      .toBe('https://lh5.googleusercontent.com/-abc/AAAA/BBBB/s64-c/photo.jpg');
  });

  it('gives nothing for missing, non-Google or non-https pictures', () => {
    expect(smallPhotoUrl(null)).toBeNull();
    expect(smallPhotoUrl('')).toBeNull();
    expect(smallPhotoUrl('not a url')).toBeNull();
    expect(smallPhotoUrl('https://evil.example/a.png')).toBeNull();
    expect(smallPhotoUrl('https://googleusercontent.com.evil.example/a')).toBeNull();
    expect(smallPhotoUrl('http://lh3.googleusercontent.com/a/x')).toBeNull();
    expect(smallPhotoUrl('javascript:alert(1)')).toBeNull();
  });
});
