// The generated mask ranks pixels in the order they melt from the original edge.
window.createIcebergMelt = function createIcebergMelt(texture, canvas){
  const context = canvas.getContext("2d");
  if(!context || typeof ICEBERG_MELT_MASK === "undefined") return null;

  const map = new Image();
  map.src = ICEBERG_MELT_MASK;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const duration = 880;
  let displayed = 0;
  let target = 0;
  let frame = 0;
  let paint;

  Promise.all([texture.decode(), map.decode()]).then(function(){
    const width = map.naturalWidth;
    const height = map.naturalHeight;
    const reflectionHeight = Math.round(height * .46);
    const ice = document.createElement("canvas");
    const matte = document.createElement("canvas");
    ice.width = matte.width = canvas.width = width;
    ice.height = matte.height = height;
    canvas.height = height + reflectionHeight;
    const iceContext = ice.getContext("2d");
    const maskContext = matte.getContext("2d", { willReadFrequently: true });
    if(!iceContext || !maskContext) return;

    maskContext.drawImage(map, 0, 0);
    const mask = maskContext.getImageData(0, 0, width, height);
    const maskPixels = mask.data;
    const alphaByLevel = new Uint8ClampedArray(256);
    const fade = context.createLinearGradient(0, height, 0, canvas.height);
    fade.addColorStop(0, "black");
    fade.addColorStop(.8, "transparent");

    paint = function(progress){
      displayed = progress;
      context.clearRect(0, 0, width, canvas.height);
      if(progress === 1) return;

      iceContext.clearRect(0, 0, width, height);
      iceContext.drawImage(texture, 0, 0, width, height);
      if(progress > 0){
        const cutoff = progress * 255;
        for(let level = 1; level < alphaByLevel.length; level++) alphaByLevel[level] = (level - cutoff) * 64;
        for(let i = 0; i < maskPixels.length; i += 4) maskPixels[i + 3] = alphaByLevel[maskPixels[i]];
        maskContext.putImageData(mask, 0, 0);
        iceContext.globalCompositeOperation = "destination-in";
        iceContext.drawImage(matte, 0, 0);
        iceContext.globalCompositeOperation = "source-over";
      }

      context.save();
      context.translate(0, canvas.height);
      context.scale(1, -reflectionHeight / height);
      context.globalAlpha = .32;
      context.drawImage(ice, 0, 0);
      context.restore();
      context.globalCompositeOperation = "destination-in";
      context.fillStyle = fade;
      context.fillRect(0, height, width, reflectionHeight);
      context.globalCompositeOperation = "source-over";
      context.drawImage(ice, 0, 0);
    };

    paint(target);
    canvas.hidden = false;
    canvas.parentElement.setAttribute("data-edge-melt", "");
  }).catch(function(){ /* The static iceberg covers browsers that cannot decode the mask. */ });

  return function update(progress, animate){
    const snap = !animate || progress === 0 || reducedMotion.matches;
    if(progress === target && (!snap || displayed === progress)) return;
    target = progress;
    cancelAnimationFrame(frame);
    if(!paint) return;
    if(snap){
      paint(progress);
      return;
    }

    const from = displayed;
    const start = performance.now();
    function advance(now){
      const elapsed = Math.max(0, now - start);
      if(elapsed >= duration || reducedMotion.matches){
        paint(progress);
        return;
      }
      const fraction = elapsed / duration;
      const eased = fraction * fraction * (3 - 2 * fraction);
      paint(from + (progress - from) * eased);
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
  };
};
