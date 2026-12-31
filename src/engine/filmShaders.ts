export const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec2 aPosition;
layout(location = 1) in vec2 aTexCoord;

uniform vec2 uScale;
uniform vec2 uOffset;
uniform int uFlipY;
out vec2 vTexCoord;

void main() {
    gl_Position = vec4(aPosition * uScale + uOffset, 0.0, 1.0);
    vTexCoord = vec2(aTexCoord.x, uFlipY == 1 ? (1.0 - aTexCoord.y) : aTexCoord.y);
}
`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 vTexCoord;
out vec4 fragColor;

uniform sampler2D uImage;
uniform sampler2D uRetouchTex;
uniform int uHasRetouch;
uniform int uApplyRetouchOnOriginal;
uniform sampler3D uLutTex;
uniform vec2 uTexelSize;

uniform int uRecipeEnabled;
uniform int uHasLut;
uniform float uLutSize;
uniform float uLutStrength;
uniform int uLutExpectsSrgb;
uniform int uInputIsSrgb;
uniform int uShowOriginal;

// Stage 1: Fujifilm X-Processor 5 Recipe Uniforms
uniform float uExposureEv;
uniform int uWbMode;            // 0 = Auto, 1 = White Priority, 2 = Ambiance Priority, 3 = Kelvin
uniform float uWbKelvin;        // 2500.0 .. 10000.0
uniform vec3 uWbWhiteGain;
uniform vec3 uWbAmbGain;
uniform float uWbRed;           // -9 .. +9
uniform float uWbBlue;          // -9 .. +9
uniform int uDrMode;            // 0 = DR100, 1 = DR200, 2 = DR400
uniform float uHighlightTone;   // -2.0 .. +4.0
uniform float uShadowTone;      // -2.0 .. +4.0
uniform float uColor;           // -4 .. +4
uniform int uColorChrome;       // 0 = Off, 1 = Weak, 2 = Strong
uniform int uColorChromeBlue;   // 0 = Off, 1 = Weak, 2 = Strong
uniform float uClarity;         // -5 .. +5
uniform float uSharpness;       // -4 .. +4
uniform float uNoiseReduction;  // -4 .. +4
uniform int uGrainMode;         // 0 = Off, 1 = Weak, 2 = Strong
uniform int uGrainSize;         // 0 = Small, 1 = Large

// Stage 2: Independent Lightroom Photo-Editing Uniforms
uniform float uLrExposure;           // -5.0 .. +5.0 EV
uniform sampler2D uSubjectMaskTex;
uniform int uHasSubjectMask;
uniform float uSubjectExposureEv;    // -2.0 .. +2.0 EV
uniform float uBackgroundExposureEv; // -2.0 .. +2.0 EV
uniform float uLrContrast;           // -100 .. +100
uniform float uLrHighlights;         // -100 .. +100
uniform float uLrShadows;            // -100 .. +100
uniform float uLrWhites;             // -100 .. +100
uniform float uLrBlacks;             // -100 .. +100
uniform float uLrTemp;               // -100 .. +100
uniform float uLrTint;               // -100 .. +100
uniform float uLrVibrance;           // -100 .. +100
uniform float uLrSaturation;         // -100 .. +100
uniform int uLrBw;                   // 0 or 1
uniform int uLrHasHsl;               // 0 or 1
uniform vec3 uLrHsl[8];              // [hue, sat, lum] in -100..+100 for 8 color bands
uniform float uLrTexture;            // -100 .. +100
uniform float uLrClarity;            // -100 .. +100
uniform float uLrDehaze;             // -100 .. +100
uniform float uLrVignette;           // -100 .. +100
uniform float uLrFade;               // 0 .. 100
uniform float uLrGrain;              // 0 .. 100
uniform float uLrGrainSize;          // 0 .. 100
uniform float uLrSharpening;         // 0 .. 150
uniform float uLrNoiseReduction;     // 0 .. 100
uniform float uLrColorNoiseReduction;// 0 .. 100

// Stage 3: Lightroom-style Multi-Layer Local Masks (up to 8 independent masks)
uniform sampler2D uLocalMaskPack0;   // R,G,B,A = masks 0..3
uniform sampler2D uLocalMaskPack1;   // R,G,B,A = masks 4..7
uniform int uLocalMaskCount;         // 0 .. 8
uniform vec4 uLocalMaskLight0[8];    // (exposure, contrast, highlights, shadows)
uniform vec4 uLocalMaskLight1[8];    // (whites, blacks, temp, tint)
uniform vec4 uLocalMaskColorFx[8];   // (saturation, clarity, dehaze, sharpness)

// Geometry / Crop Uniforms
uniform int uRotation;               // 0 = 0, 1 = 90 CW, 2 = 180, 3 = 270 CW
uniform float uStraightenRad;        // radians (-45 deg .. +45 deg)
uniform float uStraightenScale;      // >= 1.0 auto-inscribed scale to avoid black corners
uniform float uOrientedAspect;       // oriented uncropped width / height
uniform int uFlipH;                  // 0 or 1
uniform int uFlipV;                  // 0 or 1
uniform vec2 uCropUvOffset;          // [0, 1) top-left inside oriented frame
uniform vec2 uCropUvScale;           // (0, 1] size inside oriented frame

const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

float getLuma(vec3 c) {
    return dot(c, LUMA_WEIGHTS);
}

vec3 linearToSrgb(vec3 c) {
    vec3 clamped = max(c, vec3(0.0));
    vec3 lo = clamped * 12.92;
    vec3 hi = 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), clamped));
}

vec3 srgbToLinear(vec3 c) {
    vec3 clamped = max(c, vec3(0.0));
    vec3 lo = clamped / 12.92;
    vec3 hi = pow((clamped + 0.055) / 1.055, vec3(2.4));
    return mix(lo, hi, step(vec3(0.04045), clamped));
}

vec2 transformFrameUvToSource(vec2 frameUv) {
    vec2 uv = uCropUvOffset + frameUv * uCropUvScale;

    if (uFlipH == 1) uv.x = 1.0 - uv.x;
    if (uFlipV == 1) uv.y = 1.0 - uv.y;

    if (abs(uStraightenRad) > 0.0005) {
        vec2 p = uv - 0.5;
        vec2 q = vec2(p.x * uOrientedAspect, p.y);
        float c = cos(-uStraightenRad);
        float s = sin(-uStraightenRad);
        vec2 rot = vec2(q.x * c - q.y * s, q.x * s + q.y * c) / max(uStraightenScale, 1.0);
        uv = vec2(rot.x / max(uOrientedAspect, 0.001), rot.y) + 0.5;
    }

    if (uRotation == 1) {
        return vec2(uv.y, 1.0 - uv.x);
    } else if (uRotation == 2) {
        return vec2(1.0 - uv.x, 1.0 - uv.y);
    } else if (uRotation == 3) {
        return vec2(1.0 - uv.y, uv.x);
    }
    return uv;
}

vec3 kelvinToLinearRgb(float kelvin) {
    float t = clamp(kelvin, 1500.0, 15000.0) / 100.0;
    float r;
    float g;
    float b;

    if (t <= 66.0) {
        r = 1.0;
        g = clamp((99.4708025861 * log(t) - 161.1195681661) / 255.0, 0.0, 1.0);
        if (t <= 19.0) {
            b = 0.0;
        } else {
            b = clamp((138.5177312231 * log(t - 10.0) - 305.0447927307) / 255.0, 0.0, 1.0);
        }
    } else {
        r = clamp((329.698727446 * pow(t - 60.0, -0.1332047592)) / 255.0, 0.0, 1.0);
        g = clamp((288.1221695283 * pow(t - 60.0, -0.0755148492)) / 255.0, 0.0, 1.0);
        b = 1.0;
    }
    return max(srgbToLinear(vec3(r, g, b)), vec3(0.01));
}

float rgbToHue(vec3 c) {
    float cMax = max(c.r, max(c.g, c.b));
    float cMin = min(c.r, min(c.g, c.b));
    float d = cMax - cMin;
    if (d < 0.0001) return 0.0;
    float h;
    if (cMax == c.r) {
        h = mod((c.g - c.b) / d, 6.0);
    } else if (cMax == c.g) {
        h = ((c.b - c.r) / d) + 2.0;
    } else {
        h = ((c.r - c.g) / d) + 4.0;
    }
    h /= 6.0;
    return h < 0.0 ? h + 1.0 : h;
}

vec3 rgbToHsl(vec3 c) {
    float cMax = max(c.r, max(c.g, c.b));
    float cMin = min(c.r, min(c.g, c.b));
    float l = 0.5 * (cMax + cMin);
    float d = cMax - cMin;
    if (d < 0.00001) {
        return vec3(0.0, 0.0, l);
    }
    float s = (l > 0.5) ? (d / max(2.0 - cMax - cMin, 0.0001)) : (d / max(cMax + cMin, 0.0001));
    float h = rgbToHue(c);
    return vec3(h, s, l);
}

float hueToChannel(float p, float q, float t) {
    float tt = fract(t);
    if (tt < 1.0 / 6.0) return p + (q - p) * 6.0 * tt;
    if (tt < 0.5) return q;
    if (tt < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - tt) * 6.0;
    return p;
}

vec3 hslToRgb(vec3 hsl) {
    float h = fract(hsl.x);
    float s = clamp(hsl.y, 0.0, 1.0);
    float l = clamp(hsl.z, 0.0, 1.0);
    if (s < 0.0001) return vec3(l);
    float q = (l < 0.5) ? (l * (1.0 + s)) : (l + s - l * s);
    float p = 2.0 * l - q;
    return vec3(
        hueToChannel(p, q, h + 1.0 / 3.0),
        hueToChannel(p, q, h),
        hueToChannel(p, q, h - 1.0 / 3.0)
    );
}

// =========================================================================
// Base Image + Layer 2 Retouch (straight RGBA8 sRGB -> linear RGBA16F)
// =========================================================================

vec3 sampleBaseLinear(vec2 uv) {
    vec3 base = texture(uImage, uv).rgb;
    if (uHasRetouch == 1) {
        vec4 retouchSample = texture(uRetouchTex, uv);
        if (retouchSample.a > 0.004) {
            vec3 straightRgb = clamp(retouchSample.rgb / retouchSample.a, 0.0, 1.0);
            base = mix(base, srgbToLinear(straightRgb), retouchSample.a);
        }
    }
    return base;
}

// =========================================================================
// Stage 1 Helpers: Fujifilm Recipe Pipeline
// =========================================================================

vec3 sampleNeutralLinear(vec2 uv) {
    if (uInputIsSrgb != 0) {
        return clamp(sampleBaseLinear(uv), 0.0, 1.0);
    }
    return max(sampleBaseLinear(uv), vec3(0.0));
}

vec3 applyRecipeExposureAndWb(vec3 lin) {
    float totalEv = uExposureEv;
    vec3 c = lin * exp2(totalEv);

    if (uInputIsSrgb == 0) {
        if (uWbMode == 1) {
            c *= uWbWhiteGain;
        } else if (uWbMode == 2) {
            c *= uWbAmbGain;
        } else if (uWbMode == 3) {
            vec3 ref5500 = kelvinToLinearRgb(5500.0);
            vec3 targetK = kelvinToLinearRgb(uWbKelvin);
            vec3 kGain = ref5500 / targetK;
            float norm = max(dot(kGain, LUMA_WEIGHTS), 0.001);
            kGain /= norm;
            c *= mix(vec3(1.0), kGain, 0.78);
        }
    } else if (uWbMode == 3) {
        vec3 ref5500 = kelvinToLinearRgb(5500.0);
        vec3 targetK = kelvinToLinearRgb(uWbKelvin);
        vec3 kGain = ref5500 / targetK;
        float norm = max(dot(kGain, LUMA_WEIGHTS), 0.001);
        kGain /= norm;
        c *= mix(vec3(1.0), kGain, 0.78);
    }

    float rGain = exp2(uWbRed * 0.032);
    float bGain = exp2(uWbBlue * 0.032);
    float gGain = exp2(-(uWbRed + uWbBlue) * 0.008);
    vec3 wbVec = vec3(rGain, gGain, bGain);
    if (uInputIsSrgb != 0) {
        wbVec /= max(getLuma(wbVec), 0.001);
    }
    c *= wbVec;
    return max(c, vec3(0.0));
}

vec3 applyDynamicRange(vec3 lin) {
    if (uInputIsSrgb != 0) {
        if (uDrMode == 1) {
            return lin / (1.0 + max(lin - 0.65, vec3(0.0)) * 0.30);
        } else if (uDrMode == 2) {
            return lin / (1.0 + max(lin - 0.55, vec3(0.0)) * 0.45);
        }
        return lin;
    }

    if (uDrMode == 0) {
        return lin / (1.0 + max(lin - 0.85, vec3(0.0)) * 0.35);
    }
    float drBoost = (uDrMode == 1) ? 1.45 : 2.05;
    float knee = (uDrMode == 1) ? 0.55 : 0.42;
    vec3 lifted = lin * drBoost;
    vec3 excess = max(lifted - knee, vec3(0.0));
    vec3 compressed = knee + (1.0 - knee) * (excess / (excess + (1.0 - knee) * 1.15));
    return mix(lifted, compressed, step(vec3(knee), lifted));
}

vec3 sampleRecipeLinearWithNr(vec2 uv) {
    vec3 center = applyDynamicRange(applyRecipeExposureAndWb(sampleBaseLinear(uv)));
    if (uNoiseReduction <= -3.5) {
        return center;
    }
    float strength = clamp((uNoiseReduction + 4.0) / 8.0, 0.0, 1.0);
    if (strength < 0.05) return center;

    float sigmaRange = mix(0.015, 0.10, strength);
    float centerLuma = getLuma(center);
    vec3 accum = center;
    float wSum = 1.0;

    vec2 offsets[8] = vec2[8](
        vec2(-1.0, -1.0), vec2(0.0, -1.0), vec2(1.0, -1.0),
        vec2(-1.0,  0.0),                  vec2(1.0,  0.0),
        vec2(-1.0,  1.0), vec2(0.0,  1.0), vec2(1.0,  1.0)
    );

    for (int i = 0; i < 8; i++) {
        vec3 s = applyDynamicRange(applyRecipeExposureAndWb(sampleBaseLinear(uv + offsets[i] * uTexelSize)));
        float diff = abs(getLuma(s) - centerLuma);
        float rangeW = exp(-(diff * diff) / (2.0 * sigmaRange * sigmaRange));
        float spatialW = (abs(offsets[i].x) + abs(offsets[i].y) > 1.5) ? 0.5 : 0.85;
        float w = rangeW * spatialW * strength;
        accum += s * w;
        wSum += w;
    }
    return accum / wSum;
}

vec3 apply3DLutFull(vec3 color) {
    if (uHasLut == 0 || uLutSize < 2.0) return color;
    vec3 clamped = clamp(color, 0.0, 1.0);
    vec3 lutCoord = (clamped * (uLutSize - 1.0) + 0.5) / uLutSize;
    return texture(uLutTex, lutCoord).rgb;
}

vec3 applyRecipeToneAndColor(vec3 srgb) {
    float luma = getLuma(srgb);

    float wShadow = smoothstep(0.58, 0.05, luma) * smoothstep(0.0, 0.08, luma);
    float shadowDelta = -uShadowTone * 0.042 * wShadow;

    float wHigh = smoothstep(0.42, 0.95, luma) * (1.0 - smoothstep(0.95, 1.0, luma) * 0.4);
    float highDelta = uHighlightTone * 0.042 * wHigh;

    float newLuma = clamp(luma + shadowDelta + highDelta, 0.0, 1.0);
    float scale = (luma > 0.0001) ? (newLuma / luma) : 1.0;
    vec3 toned = mix(srgb + (newLuma - luma), srgb * scale, 0.65);
    toned = clamp(toned, 0.0, 1.0);

    if (abs(uColor) > 0.01) {
        float cMax = max(toned.r, max(toned.g, toned.b));
        float cMin = min(toned.r, min(toned.g, toned.b));
        float sat = cMax - cMin;
        float vibranceWeight = (uColor > 0.0) ? (1.0 - sat * 0.55) : 1.0;
        float satFactor = 1.0 + (uColor * 0.115 * vibranceWeight);
        float tLuma = getLuma(toned);
        toned = clamp(mix(vec3(tLuma), toned, satFactor), 0.0, 1.0);
    }

    if (uColorChrome > 0) {
        float cMax = max(toned.r, max(toned.g, toned.b));
        float cMin = min(toned.r, min(toned.g, toned.b));
        float chroma = cMax - cMin;
        float tLuma = getLuma(toned);

        float satMask = smoothstep(0.16, 0.70, chroma);
        float lumaMask = smoothstep(0.04, 0.20, tLuma) * (1.0 - smoothstep(0.88, 1.0, tLuma) * 0.45);
        float strength = (uColorChrome == 1) ? 0.26 : 0.50;
        float gammaBoost = 1.0 + strength * satMask * lumaMask;

        toned = pow(max(toned, vec3(0.0001)), vec3(gammaBoost));
        toned = clamp(toned, 0.0, 1.0);
    }

    if (uColorChromeBlue > 0) {
        float cMax = max(toned.r, max(toned.g, toned.b));
        float cMin = min(toned.r, min(toned.g, toned.b));
        float chroma = cMax - cMin;
        float tLuma = getLuma(toned);
        float h = rgbToHue(toned);

        float hueDist = min(abs(h - 0.617), 1.0 - abs(h - 0.617));
        float blueHueMask = 1.0 - smoothstep(0.045, 0.14, hueDist);
        float blueSatMask = smoothstep(0.07, 0.42, chroma);
        float lumaMask = smoothstep(0.06, 0.28, tLuma);
        float mask = blueHueMask * blueSatMask * lumaMask;

        float strength = (uColorChromeBlue == 1) ? 0.28 : 0.55;
        vec3 blueGamma = vec3(
            1.0 + strength * mask * 1.15,
            1.0 + strength * mask * 1.00,
            1.0 + strength * mask * 0.68
        );
        toned = pow(max(toned, vec3(0.0001)), blueGamma);
        toned = clamp(toned, 0.0, 1.0);
    }

    return toned;
}

vec3 applyRecipeClarity(vec3 baseColor, vec2 uv) {
    if (abs(uClarity) < 0.05) return baseColor;

    float aspect = uTexelSize.y / max(uTexelSize.x, 1e-6);
    vec2 rInner = vec2(0.0045, 0.0045 * aspect);
    vec2 rOuter = vec2(0.0110, 0.0110 * aspect);

    vec2 dirs[8] = vec2[8](
        vec2( 1.0,  0.0), vec2(-1.0,  0.0),
        vec2( 0.0,  1.0), vec2( 0.0, -1.0),
        vec2( 0.707,  0.707), vec2(-0.707,  0.707),
        vec2( 0.707, -0.707), vec2(-0.707, -0.707)
    );

    vec3 centerSrgb = linearToSrgb(applyDynamicRange(applyRecipeExposureAndWb(sampleBaseLinear(uv))));
    float centerL = getLuma(centerSrgb);

    vec3 blurAccum = vec3(0.0);
    float wSum = 0.0;
    for (int i = 0; i < 8; i++) {
        vec3 s1 = linearToSrgb(applyDynamicRange(applyRecipeExposureAndWb(sampleBaseLinear(uv + dirs[i] * rInner))));
        vec3 s2 = linearToSrgb(applyDynamicRange(applyRecipeExposureAndWb(sampleBaseLinear(uv + dirs[i] * rOuter))));
        blurAccum += s1 * 1.0 + s2 * 0.65;
        wSum += 1.65;
    }
    vec3 wideBlur = blurAccum / wSum;
    float blurL = getLuma(wideBlur);

    float luma = getLuma(baseColor);
    float midtoneMask = smoothstep(0.03, 0.25, luma) * (1.0 - smoothstep(0.75, 0.98, luma));

    if (uClarity > 0.0) {
        float detail = centerL - blurL;
        float amount = (uClarity / 5.0) * 0.55;
        return clamp(baseColor + vec3(detail * amount * (0.35 + 0.65 * midtoneMask)), 0.0, 1.0);
    } else {
        float negAmt = (-uClarity / 5.0);
        float detail = centerL - blurL;
        vec3 softened = baseColor - vec3(detail * negAmt * 0.42);
        float bloomMask = smoothstep(0.45, 0.95, blurL);
        vec3 bloomed = mix(softened, max(softened, wideBlur * 1.04), bloomMask * negAmt * 0.35);
        return clamp(bloomed, 0.0, 1.0);
    }
}

vec3 applyRecipeSharpness(vec3 baseColor, vec2 uv) {
    if (abs(uSharpness) < 0.05) return baseColor;

    float cL = getLuma(linearToSrgb(applyRecipeExposureAndWb(sampleBaseLinear(uv))));
    float nL = getLuma(linearToSrgb(applyRecipeExposureAndWb(sampleBaseLinear(uv + vec2(0.0, -uTexelSize.y)))));
    float sL = getLuma(linearToSrgb(applyRecipeExposureAndWb(sampleBaseLinear(uv + vec2(0.0,  uTexelSize.y)))));
    float eL = getLuma(linearToSrgb(applyRecipeExposureAndWb(sampleBaseLinear(uv + vec2( uTexelSize.x, 0.0)))));
    float wL = getLuma(linearToSrgb(applyRecipeExposureAndWb(sampleBaseLinear(uv + vec2(-uTexelSize.x, 0.0)))));

    float blurL = (nL + sL + eL + wL) * 0.25;
    float detail = cL - blurL;

    float threshold = 0.012;
    float maskedDetail = sign(detail) * max(abs(detail) - threshold, 0.0);

    float amount = uSharpness * 0.35;
    return clamp(baseColor + vec3(maskedDetail * amount), 0.0, 1.0);
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float smoothNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec3 applyRecipeFilmGrain(vec3 color, vec2 uv) {
    if (uGrainMode == 0) return color;

    float aspect = uTexelSize.x / max(uTexelSize.y, 1e-6);
    vec2 aspectUv = vec2(uv.x * aspect, uv.y);

    float organicNoise;
    if (uGrainSize == 0) {
        vec2 p = aspectUv * 1250.0;
        float n1 = smoothNoise(p);
        float n2 = hash12(floor(p * 1.4) + vec2(17.1, 31.7));
        organicNoise = ((n1 * 0.6 + n2 * 0.4) - 0.5);
    } else {
        vec2 p = aspectUv * 560.0;
        float nCoarse = smoothNoise(p);
        float nFine = smoothNoise(p * 2.15 + vec2(19.3, 41.7));
        organicNoise = ((nCoarse * 0.72 + nFine * 0.28) - 0.5) * 1.25;
    }

    float luma = getLuma(color);
    float midtoneMask = 4.0 * luma * (1.0 - luma);
    float strength = (uGrainMode == 1) ? 0.085 : 0.175;
    return clamp(color + vec3(organicNoise * strength * (0.25 + 0.75 * midtoneMask)), 0.0, 1.0);
}

vec3 evaluateRecipeLayer(vec2 srcUv, vec2 frameUv) {
    vec3 neutralSrgb = linearToSrgb(sampleNeutralLinear(srcUv));
    if (uRecipeEnabled == 0 || uLutStrength <= 0.001) {
        return neutralSrgb;
    }

    vec3 linearImg = sampleRecipeLinearWithNr(srcUv);
    vec3 srgbBase = linearToSrgb(linearImg);
    vec3 graded;

    if (uHasLut == 0 || uLutSize < 2.0) {
        graded = srgbBase;
    } else if (uInputIsSrgb != 0 && uLutExpectsSrgb == 1) {
        // abpy/FujifilmCameraProfiles *_sRGB.cube LUTs bake in a steep camera-profile
        // base curve (mapping sRGB 0.45 -> 0.62..0.70, 0.60 -> 0.79..0.87).
        // Pre-scale linear input by 0.55 (~ -0.86 EV) so midtones land ~1:1 in the LUT,
        // then blend luminance additively toward the original image so highlights
        // don't blow out, shadows don't crush, and toe color casts aren't amplified.
        float refLuma = getLuma(srgbBase);
        vec3 lutInSrgb = clamp(linearToSrgb(clamp(linearImg * 0.55, 0.0, 1.0)), 0.0, 1.0);
        vec3 lutOut = apply3DLutFull(lutInSrgb);
        float lutLuma = getLuma(lutOut);
        float targetLuma = mix(refLuma, lutLuma, 0.35);
        graded = clamp(lutOut + vec3(targetLuma - lutLuma), 0.0, 1.0);
    } else if (uLutExpectsSrgb == 1) {
        graded = apply3DLutFull(srgbBase);
    } else {
        vec3 clampedLin = clamp(linearImg, 0.0, 1.0);
        vec3 lutCoord = (clampedLin * (uLutSize - 1.0) + 0.5) / uLutSize;
        graded = texture(uLutTex, lutCoord).rgb;
    }

    vec3 recipeColor = applyRecipeToneAndColor(graded);
    recipeColor = applyRecipeClarity(recipeColor, srcUv);
    recipeColor = applyRecipeSharpness(recipeColor, srcUv);
    recipeColor = applyRecipeFilmGrain(recipeColor, frameUv);

    return mix(neutralSrgb, recipeColor, clamp(uLutStrength, 0.0, 1.0));
}

// =========================================================================
// Stage 2 Helpers: Pure Lightroom Photo Editing Pipeline
// =========================================================================

vec3 applyLrNoiseReduction(vec3 baseSrgb, vec2 srcUv) {
    if (uLrNoiseReduction < 0.5 && uLrColorNoiseReduction < 0.5) {
        return baseSrgb;
    }

    vec3 centerRaw = linearToSrgb(sampleNeutralLinear(srcUv));
    float centerL = getLuma(centerRaw);

    float lumaStr = clamp(uLrNoiseReduction / 100.0, 0.0, 1.0);
    float chromaStr = clamp(uLrColorNoiseReduction / 100.0, 0.0, 1.0);
    float sigmaL = mix(0.02, 0.14, lumaStr);
    float sigmaC = mix(0.05, 0.28, chromaStr);

    vec2 offsets[8] = vec2[8](
        vec2(-1.0, -1.0), vec2(0.0, -1.0), vec2(1.0, -1.0),
        vec2(-1.0,  0.0),                  vec2(1.0,  0.0),
        vec2(-1.0,  1.0), vec2(0.0,  1.0), vec2(1.0,  1.0)
    );

    vec3 lumaAccum = centerRaw;
    float lumaW = 1.0;
    vec3 chromaAccum = centerRaw;
    float chromaW = 1.0;

    for (int i = 0; i < 8; i++) {
        vec3 s = linearToSrgb(sampleNeutralLinear(srcUv + offsets[i] * uTexelSize * 1.25));
        float diff = abs(getLuma(s) - centerL);
        float spW = (abs(offsets[i].x) + abs(offsets[i].y) > 1.5) ? 0.55 : 0.9;
        if (lumaStr > 0.005) {
            float rw = exp(-(diff * diff) / (2.0 * sigmaL * sigmaL));
            float w = rw * spW * lumaStr;
            lumaAccum += s * w;
            lumaW += w;
        }
        if (chromaStr > 0.005) {
            float rw = exp(-(diff * diff) / (2.0 * sigmaC * sigmaC));
            float w = rw * spW * chromaStr;
            chromaAccum += s * w;
            chromaW += w;
        }
    }

    vec3 result = baseSrgb;
    if (lumaStr > 0.005) {
        vec3 smoothL = lumaAccum / lumaW;
        float deltaL = getLuma(smoothL) - centerL;
        result = clamp(result + vec3(deltaL * 0.85), 0.0, 1.0);
    }
    if (chromaStr > 0.005) {
        vec3 smoothC = chromaAccum / chromaW;
        vec3 origChroma = centerRaw - vec3(centerL);
        vec3 smoothChroma = smoothC - vec3(getLuma(smoothC));
        result = clamp(result + (smoothChroma - origChroma) * chromaStr, 0.0, 1.0);
    }
    return result;
}

vec3 applyLrExposureAndWb(vec3 srgb, vec2 srcUv) {
    bool hasLocalExp = uHasSubjectMask == 1 &&
        (abs(uSubjectExposureEv) >= 0.005 || abs(uBackgroundExposureEv) >= 0.005);
    if (!hasLocalExp && abs(uLrExposure) < 0.005 && abs(uLrTemp) < 0.5 && abs(uLrTint) < 0.5) {
        return srgb;
    }

    vec3 lin = srgbToLinear(srgb);

    float totalEv = uLrExposure;
    if (hasLocalExp) {
        float subjMask = texture(uSubjectMaskTex, srcUv).r;
        totalEv += mix(uBackgroundExposureEv, uSubjectExposureEv, subjMask);
    }

    if (abs(totalEv) >= 0.005) {
        lin *= exp2(totalEv);
    }

    if (abs(uLrTemp) >= 0.5 || abs(uLrTint) >= 0.5) {
        float t = uLrTemp / 100.0;
        float tn = uLrTint / 100.0;
        vec3 wbGain = vec3(
            exp2(t * 0.42 + tn * 0.14),
            exp2(-tn * 0.28),
            exp2(-t * 0.44 + tn * 0.14)
        );
        float norm = max(getLuma(wbGain), 0.001);
        lin *= (wbGain / norm);
    }

    // Soft highlight roll-off above 1.0 so lifted exposure looks photographic
    vec3 excess = max(lin - 0.92, vec3(0.0));
    vec3 rolled = 0.92 + (1.0 - 0.92) * (excess / (excess + 0.25));
    lin = mix(lin, rolled, step(vec3(0.92), lin));

    return linearToSrgb(clamp(lin, 0.0, 1.0));
}

vec3 applyLrTone(vec3 srgb) {
    vec3 c = srgb;

    // Contrast (smooth S-curve around mid-gray)
    if (abs(uLrContrast) > 0.5) {
        float cn = uLrContrast / 100.0;
        float factor = (cn >= 0.0) ? (1.0 + cn * 0.72) : (1.0 + cn * 0.55);
        c = clamp(vec3(0.5) + (c - vec3(0.5)) * factor, 0.0, 1.0);
    }

    // Highlights & Shadows (true Lightroom polarity: +Highlights brightens, +Shadows lifts)
    if (abs(uLrHighlights) > 0.5 || abs(uLrShadows) > 0.5) {
        float l = getLuma(c);
        float wHigh = smoothstep(0.40, 0.96, l) * (1.0 - smoothstep(0.96, 1.0, l) * 0.35);
        float wShad = smoothstep(0.58, 0.04, l) * smoothstep(0.0, 0.05, l);
        float highDelta = (uLrHighlights / 100.0) * 0.28 * wHigh;
        float shadDelta = (uLrShadows / 100.0) * 0.32 * wShad;
        float targetL = clamp(l + highDelta + shadDelta, 0.0, 1.0);
        float ratio = (l > 0.001) ? (targetL / l) : 1.0;
        c = clamp(mix(c + (targetL - l), c * ratio, 0.60), 0.0, 1.0);
    }

    // Whites & Blacks endpoints
    if (abs(uLrWhites) > 0.5 || abs(uLrBlacks) > 0.5) {
        float l = getLuma(c);
        float wMask = smoothstep(0.52, 1.0, l);
        float bMask = smoothstep(0.48, 0.0, l);
        float wDelta = (uLrWhites / 100.0) * 0.25 * wMask;
        float bDelta = (uLrBlacks / 100.0) * 0.24 * bMask;
        float targetL = clamp(l + wDelta + bDelta, 0.0, 1.0);
        float ratio = (l > 0.001) ? (targetL / l) : 1.0;
        c = clamp(mix(c + (targetL - l), c * ratio, 0.55), 0.0, 1.0);
    }

    return c;
}

float hueBandWeight(float h, float center, float halfWidth) {
    float dist = abs(h - center);
    dist = min(dist, 1.0 - dist);
    if (dist >= halfWidth) return 0.0;
    float t = 1.0 - (dist / halfWidth);
    return t * t * (3.0 - 2.0 * t);
}

vec3 applyLrColorAndHsl(vec3 srgb) {
    vec3 c = srgb;

    // Vibrance (smart saturation protecting skin tones & already saturated colors)
    if (abs(uLrVibrance) > 0.5) {
        float cMax = max(c.r, max(c.g, c.b));
        float cMin = min(c.r, min(c.g, c.b));
        float sat = cMax - cMin;
        float h = rgbToHue(c);
        float skinProtect = 1.0 - 0.45 * hueBandWeight(h, 0.075, 0.09);
        float v = uLrVibrance / 100.0;
        float satMask = (v > 0.0) ? ((1.0 - sat * 0.68) * skinProtect) : 1.0;
        float factor = max(0.0, 1.0 + v * 0.72 * satMask);
        float l = getLuma(c);
        c = clamp(mix(vec3(l), c, factor), 0.0, 1.0);
    }

    // Saturation
    if (abs(uLrSaturation) > 0.5) {
        float satMult = max(0.0, 1.0 + (uLrSaturation / 100.0));
        float l = getLuma(c);
        c = clamp(mix(vec3(l), c, satMult), 0.0, 1.0);
    }

    // 8-Channel HSL Color Mixer
    if (uLrHasHsl == 1) {
        vec3 hsl = rgbToHsl(c);
        if (hsl.y > 0.015) {
            float centers[8] = float[8](
                0.000, 0.083, 0.167, 0.333, 0.500, 0.625, 0.764, 0.889
            );
            float widths[8] = float[8](
                0.095, 0.090, 0.115, 0.165, 0.145, 0.140, 0.135, 0.115
            );
            float hShift = 0.0;
            float sShift = 0.0;
            float lShift = 0.0;
            float chromaMask = smoothstep(0.02, 0.14, hsl.y);

            for (int i = 0; i < 8; i++) {
                float w = hueBandWeight(hsl.x, centers[i], widths[i]);
                if (w > 0.0001) {
                    hShift += w * (uLrHsl[i].x / 100.0);
                    sShift += w * (uLrHsl[i].y / 100.0);
                    lShift += w * (uLrHsl[i].z / 100.0);
                }
            }

            hsl.x = fract(hsl.x + hShift * 0.085);
            hsl.y = clamp(hsl.y * max(0.0, 1.0 + sShift * 0.95), 0.0, 1.0);
            hsl.z = clamp(hsl.z + lShift * 0.24 * chromaMask * (1.0 - abs(2.0 * hsl.z - 1.0) * 0.5), 0.0, 1.0);
            c = clamp(hslToRgb(hsl), 0.0, 1.0);
        }
    }

    // B&W Conversion
    if (uLrBw == 1) {
        float bwLuma = dot(c, vec3(0.26, 0.62, 0.12));
        c = vec3(clamp(bwLuma, 0.0, 1.0));
    }

    return c;
}

vec3 applyLrEffectsAndDetail(vec3 baseColor, vec2 srcUv, vec2 frameUv) {
    vec3 c = baseColor;

    // Dehaze
    if (abs(uLrDehaze) > 0.5) {
        float d = uLrDehaze / 100.0;
        if (d > 0.0) {
            float minC = min(c.r, min(c.g, c.b));
            float hazeMask = smoothstep(0.08, 0.85, minC);
            c = clamp((c - d * 0.18 * hazeMask) / max(1.0 - d * 0.18, 0.58), 0.0, 1.0);
            float dLuma = getLuma(c);
            c = clamp(mix(vec3(dLuma), c, 1.0 + d * 0.20), 0.0, 1.0);
        } else {
            float mist = -d * 0.30;
            c = clamp(
                mix(c, vec3(0.88, 0.90, 0.92), mist * (0.4 + 0.6 * (1.0 - getLuma(c)))),
                0.0,
                1.0
            );
        }
    }

    // Texture (fine local detail) & Sharpening
    if (abs(uLrTexture) > 0.5 || uLrSharpening > 0.5) {
        float cL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv)));
        float nL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + vec2(0.0, -uTexelSize.y))));
        float sL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + vec2(0.0,  uTexelSize.y))));
        float eL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + vec2( uTexelSize.x, 0.0))));
        float wL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + vec2(-uTexelSize.x, 0.0))));
        float fineBlur = (nL + sL + eL + wL) * 0.25;
        float fineDetail = cL - fineBlur;

        if (abs(uLrTexture) > 0.5) {
            float tAmt = (uLrTexture / 100.0) * 0.95;
            c = clamp(c + vec3(fineDetail * tAmt), 0.0, 1.0);
        }
        if (uLrSharpening > 0.5) {
            float threshold = 0.010;
            float masked = sign(fineDetail) * max(abs(fineDetail) - threshold, 0.0);
            float sAmt = (uLrSharpening / 100.0) * 1.15;
            c = clamp(c + vec3(masked * sAmt), 0.0, 1.0);
        }
    }

    // Clarity (wide midtone contrast)
    if (abs(uLrClarity) > 0.5) {
        float aspect = uTexelSize.y / max(uTexelSize.x, 1e-6);
        vec2 rInner = vec2(0.0045, 0.0045 * aspect);
        vec2 rOuter = vec2(0.0110, 0.0110 * aspect);
        vec2 dirs[8] = vec2[8](
            vec2( 1.0,  0.0), vec2(-1.0,  0.0),
            vec2( 0.0,  1.0), vec2( 0.0, -1.0),
            vec2( 0.707,  0.707), vec2(-0.707,  0.707),
            vec2( 0.707, -0.707), vec2(-0.707, -0.707)
        );
        float centerL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv)));
        float blurAccum = 0.0;
        float wSum = 0.0;
        for (int i = 0; i < 8; i++) {
            float s1 = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + dirs[i] * rInner)));
            float s2 = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + dirs[i] * rOuter)));
            blurAccum += s1 * 1.0 + s2 * 0.65;
            wSum += 1.65;
        }
        float blurL = blurAccum / wSum;
        float detail = centerL - blurL;
        float l = getLuma(c);
        float midMask = smoothstep(0.04, 0.28, l) * (1.0 - smoothstep(0.72, 0.96, l));
        float amt = (uLrClarity / 100.0) * 0.62;
        c = clamp(c + vec3(detail * amt * (0.35 + 0.65 * midMask)), 0.0, 1.0);
    }

    // Fade (matte black lift)
    if (uLrFade > 0.5) {
        float f = (uLrFade / 100.0) * 0.20;
        c = clamp(c * (1.0 - f) + vec3(f), 0.0, 1.0);
    }

    // Vignette
    if (abs(uLrVignette) > 0.5) {
        vec2 centered = (frameUv - 0.5) * 2.0;
        float dist = length(centered);
        float mask = smoothstep(0.45, 1.42, dist);
        float v = uLrVignette / 100.0;
        if (v < 0.0) {
            c = clamp(c * (1.0 + v * 0.80 * mask), 0.0, 1.0);
        } else {
            c = clamp(mix(c, vec3(1.0), v * 0.55 * mask), 0.0, 1.0);
        }
    }

    // Continuous Lightroom Grain
    if (uLrGrain > 0.5) {
        float aspect = uTexelSize.x / max(uTexelSize.y, 1e-6);
        vec2 aspectUv = vec2(frameUv.x * aspect, frameUv.y);
        float freq = mix(1400.0, 380.0, clamp(uLrGrainSize / 100.0, 0.0, 1.0));
        vec2 p = aspectUv * freq;
        float n1 = smoothNoise(p);
        float n2 = smoothNoise(p * 2.1 + vec2(17.3, 39.1));
        float grainVal = ((n1 * 0.68 + n2 * 0.32) - 0.5) * 1.2;
        float l = getLuma(c);
        float midMask = 4.0 * l * (1.0 - l);
        float strength = (uLrGrain / 100.0) * 0.22;
        c = clamp(c + vec3(grainVal * strength * (0.28 + 0.72 * midMask)), 0.0, 1.0);
    }

    return c;
}

float sampleLocalMaskWeight(int idx, vec4 p0, vec4 p1) {
    if (idx == 0) return p0.r;
    if (idx == 1) return p0.g;
    if (idx == 2) return p0.b;
    if (idx == 3) return p0.a;
    if (idx == 4) return p1.r;
    if (idx == 5) return p1.g;
    if (idx == 6) return p1.b;
    return p1.a;
}

vec3 applyLocalMasks(vec3 srgb, vec2 srcUv) {
    if (uLocalMaskCount <= 0) {
        return srgb;
    }

    vec4 pack0 = texture(uLocalMaskPack0, srcUv);
    vec4 pack1 = (uLocalMaskCount > 4) ? texture(uLocalMaskPack1, srcUv) : vec4(0.0);

    bool needFine = false;
    bool needClarity = false;
    for (int i = 0; i < 8; i++) {
        if (i >= uLocalMaskCount) break;
        if (uLocalMaskColorFx[i].w > 0.5) needFine = true;
        if (abs(uLocalMaskColorFx[i].y) > 0.5) needClarity = true;
    }

    float fineDetail = 0.0;
    if (needFine) {
        float cL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv)));
        float nL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + vec2(0.0, -uTexelSize.y))));
        float sL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + vec2(0.0,  uTexelSize.y))));
        float eL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + vec2( uTexelSize.x, 0.0))));
        float wL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv + vec2(-uTexelSize.x, 0.0))));
        fineDetail = cL - (nL + sL + eL + wL) * 0.25;
    }

    float clarityDetail = 0.0;
    if (needClarity) {
        float aspect = uTexelSize.y / max(uTexelSize.x, 1e-6);
        vec2 rInner = vec2(0.0045, 0.0045 * aspect);
        vec2 dirs[4] = vec2[4](
            vec2( 1.0,  0.0), vec2(-1.0,  0.0),
            vec2( 0.0,  1.0), vec2( 0.0, -1.0)
        );
        float centerL = getLuma(linearToSrgb(sampleNeutralLinear(srcUv)));
        float blurAccum = 0.0;
        for (int k = 0; k < 4; k++) {
            blurAccum += getLuma(linearToSrgb(sampleNeutralLinear(srcUv + dirs[k] * rInner)));
        }
        clarityDetail = centerL - (blurAccum * 0.25);
    }

    vec3 c = srgb;
    for (int i = 0; i < 8; i++) {
        if (i >= uLocalMaskCount) break;
        float m = sampleLocalMaskWeight(i, pack0, pack1);
        if (m < 0.002) continue;

        vec4 l0 = uLocalMaskLight0[i];   // exp, contrast, highlights, shadows
        vec4 l1 = uLocalMaskLight1[i];   // whites, blacks, temp, tint
        vec4 fx = uLocalMaskColorFx[i];  // sat, clarity, dehaze, sharpness

        vec3 localC = c;

        // Exposure & White Balance in linear light
        if (abs(l0.x) >= 0.005 || abs(l1.z) >= 0.5 || abs(l1.w) >= 0.5) {
            vec3 lin = srgbToLinear(localC);
            if (abs(l0.x) >= 0.005) {
                lin *= exp2(l0.x);
            }
            if (abs(l1.z) >= 0.5 || abs(l1.w) >= 0.5) {
                float t = l1.z / 100.0;
                float tn = l1.w / 100.0;
                vec3 wbGain = vec3(
                    exp2(t * 0.42 + tn * 0.14),
                    exp2(-tn * 0.28),
                    exp2(-t * 0.44 + tn * 0.14)
                );
                float norm = max(getLuma(wbGain), 0.001);
                lin *= (wbGain / norm);
            }
            vec3 excess = max(lin - 0.92, vec3(0.0));
            vec3 rolled = 0.92 + (1.0 - 0.92) * (excess / (excess + 0.25));
            lin = mix(lin, rolled, step(vec3(0.92), lin));
            localC = linearToSrgb(clamp(lin, 0.0, 1.0));
        }

        // Contrast
        if (abs(l0.y) >= 0.5) {
            float cn = l0.y / 100.0;
            float factor = (cn >= 0.0) ? (1.0 + cn * 0.72) : (1.0 + cn * 0.55);
            localC = clamp(vec3(0.5) + (localC - vec3(0.5)) * factor, 0.0, 1.0);
        }

        // Highlights & Shadows
        if (abs(l0.z) >= 0.5 || abs(l0.w) >= 0.5) {
            float l = getLuma(localC);
            float wHigh = smoothstep(0.40, 0.96, l) * (1.0 - smoothstep(0.96, 1.0, l) * 0.35);
            float wShad = smoothstep(0.58, 0.04, l) * smoothstep(0.0, 0.05, l);
            float highDelta = (l0.z / 100.0) * 0.28 * wHigh;
            float shadDelta = (l0.w / 100.0) * 0.32 * wShad;
            float targetL = clamp(l + highDelta + shadDelta, 0.0, 1.0);
            float ratio = (l > 0.001) ? (targetL / l) : 1.0;
            localC = clamp(mix(localC + (targetL - l), localC * ratio, 0.60), 0.0, 1.0);
        }

        // Whites & Blacks
        if (abs(l1.x) >= 0.5 || abs(l1.y) >= 0.5) {
            float l = getLuma(localC);
            float wMask = smoothstep(0.52, 1.0, l);
            float bMask = smoothstep(0.48, 0.0, l);
            float wDelta = (l1.x / 100.0) * 0.25 * wMask;
            float bDelta = (l1.y / 100.0) * 0.24 * bMask;
            float targetL = clamp(l + wDelta + bDelta, 0.0, 1.0);
            float ratio = (l > 0.001) ? (targetL / l) : 1.0;
            localC = clamp(mix(localC + (targetL - l), localC * ratio, 0.55), 0.0, 1.0);
        }

        // Saturation
        if (abs(fx.x) >= 0.5) {
            float satMult = max(0.0, 1.0 + (fx.x / 100.0));
            float l = getLuma(localC);
            localC = clamp(mix(vec3(l), localC, satMult), 0.0, 1.0);
        }

        // Dehaze
        if (abs(fx.z) >= 0.5) {
            float d = fx.z / 100.0;
            if (d > 0.0) {
                float minC = min(localC.r, min(localC.g, localC.b));
                float hazeMask = smoothstep(0.08, 0.85, minC);
                localC = clamp((localC - d * 0.18 * hazeMask) / max(1.0 - d * 0.18, 0.58), 0.0, 1.0);
                float dLuma = getLuma(localC);
                localC = clamp(mix(vec3(dLuma), localC, 1.0 + d * 0.20), 0.0, 1.0);
            } else {
                float mist = -d * 0.30;
                localC = clamp(
                    mix(localC, vec3(0.88, 0.90, 0.92), mist * (0.4 + 0.6 * (1.0 - getLuma(localC)))),
                    0.0,
                    1.0
                );
            }
        }

        // Clarity
        if (abs(fx.y) >= 0.5) {
            float l = getLuma(localC);
            float midMask = smoothstep(0.04, 0.28, l) * (1.0 - smoothstep(0.72, 0.96, l));
            float amt = (fx.y / 100.0) * 0.65;
            localC = clamp(localC + vec3(clarityDetail * amt * (0.35 + 0.65 * midMask)), 0.0, 1.0);
        }

        // Sharpness
        if (fx.w >= 0.5) {
            float threshold = 0.010;
            float masked = sign(fineDetail) * max(abs(fineDetail) - threshold, 0.0);
            float sAmt = (fx.w / 100.0) * 1.15;
            localC = clamp(localC + vec3(masked * sAmt), 0.0, 1.0);
        }

        c = mix(c, localC, m);
    }

    return c;
}

void main() {
    vec2 srcUv = transformFrameUvToSource(vTexCoord);

    if (uShowOriginal == 1) {
        vec3 orig = (uApplyRetouchOnOriginal == 1)
            ? sampleBaseLinear(srcUv)
            : texture(uImage, srcUv).rgb;
        if (uInputIsSrgb != 0) {
            orig = clamp(orig, 0.0, 1.0);
        } else {
            orig = max(orig, vec3(0.0));
        }
        fragColor = vec4(linearToSrgb(orig), 1.0);
        return;
    }

    // Stage 1: Selected Color Preset / Recipe Look
    vec3 stage1 = evaluateRecipeLayer(srcUv, vTexCoord);

    // Stage 2: Independent Lightroom Photo Adjustments
    vec3 stage2 = applyLrNoiseReduction(stage1, srcUv);
    stage2 = applyLrExposureAndWb(stage2, srcUv);
    stage2 = applyLrTone(stage2);
    stage2 = applyLrColorAndHsl(stage2);
    stage2 = applyLrEffectsAndDetail(stage2, srcUv, vTexCoord);

    // Stage 3: Lightroom-style Multi-Layer Local Masks
    stage2 = applyLocalMasks(stage2, srcUv);

    fragColor = vec4(stage2, 1.0);
}
`;
