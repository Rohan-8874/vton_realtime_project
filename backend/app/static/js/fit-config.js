/**
 * Garment Fitting Configuration
 *
 * All stretch / expansion parameters are centralised here.
 */

// eslint-disable-next-line no-unused-vars
const FitConfig = (() => {

    const SHIRT_CONFIG = {
        shoulderExpand: 2.2,
        bottomExpand: 1,
        elbowInfluence: 0.85,
        bottomToTopMinRatio: 0.95,
        necklineOffsetPercent: 0.5,
        hemOffsetPercent: 0.2,
        pantsOverlapPercent: 0.10,
        depthScaleMin: 0.8,
        depthScaleMax: 1.2,
        depthZMultiplier: 1.5,
        minShoulderWidth: 70,
        minTorsoHeight: 50,
    };

    const PANTS_CONFIG = {
        waistExpand: 2.2,
        ankleExpand: 1.2,
        waistOffsetPercent: 0.1,
        hemOffsetPercent: 0.2,
        depthScaleMin: 0.7,
        depthScaleMax: 1.3,
        depthZMultiplier: 2.0,
        minHipWidth: 30,
        minPantsHeight: 50,
        estimatedLegLengthPercent: 0.4,
    };

    const SMOOTHING_CONFIG = {
        alpha: 0.25,
    };

    const WARP_CONFIG = {
        divisions: 10,
        featherSize: 15,
        defaultAlpha: 1.0,
    };

    return { SHIRT_CONFIG, PANTS_CONFIG, SMOOTHING_CONFIG, WARP_CONFIG };
})();
