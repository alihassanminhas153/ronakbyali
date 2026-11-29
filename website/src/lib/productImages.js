// Separates the images already in the bucket (they only have an id) from the new
// ones (they only have a File). Only the new files are uploaded. Existing ids, such
// as the ones copied from another product, are reused and never uploaded again.
//
// items: [{ id }  or  { file }]   (the sample image uploader uses { kind: 'existing' | 'new' })
export const splitImageItems = (items = []) => ({
  existing: items.filter((i) => !isNewItem(i)),
  fresh: items.filter(isNewItem),
});

export const isNewItem = (item) => item?.kind === 'new' || Boolean(item?.file && !item?.id);

// Returns { ids, uploadedIds }:
//   ids         one bucket id per item, in the same order as `items`
//   uploadedIds only the ids created now (delete them again if the save fails)
// Throws when a new file cannot be uploaded or an item has no id at all.
//
// onProgress (optional) is called as { done, total, fraction, stage } so the form can
// show a real progress bar. Files are processed one at a time (same reason as
// optimizeImages: phones run out of memory when many photos are decoded together).
// The 2nd argument given to productService.uploadImages is also optional: if the
// service forwards it, `fraction` (0..1) tracks the progress inside the current file.
export async function resolveImageIds(items, productService, onProgress) {
  const { fresh } = splitImageItems(items);
  const total = fresh.length;
  const notify = (info) => {
    try { onProgress?.({ total, stage: 'uploading', ...info }); } catch { /* UI errors must never break an upload */ }
  };

  let uploadedIds = [];
  const rollback = async () => {
    if (uploadedIds.length) await productService.deleteImages(uploadedIds);
    uploadedIds = [];
  };

  for (let i = 0; i < total; i += 1) {
    notify({ done: i, fraction: 0 });
    let uploaded;
    try {
      uploaded = await productService.uploadImages([fresh[i].file], (fraction) => notify({ done: i, fraction }));
    } catch (error) {
      await rollback();
      throw error;
    }
    if (!uploaded || uploaded.length !== 1) {
      if (uploaded?.length) uploadedIds.push(...uploaded.map((f) => f.$id));
      await rollback();
      throw new Error(productService.lastError || 'Image upload failed.');
    }
    uploadedIds.push(uploaded[0].$id);
    notify({ done: i + 1, fraction: 0 });
  }

  let next = 0;
  const ids = items.map((item) => (isNewItem(item) ? uploadedIds[next++] : item.id));
  if (ids.some((id) => !id)) {
    await rollback();
    throw new Error('Every image needs an id. Remove the broken image and add it again.');
  }
  return { ids, uploadedIds };
}