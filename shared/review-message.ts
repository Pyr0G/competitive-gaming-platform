export const reviewMessageMinLength = 3;
export const reviewMessageMaxLength = 800;

export function validReviewMessage(value: string): boolean {
  return (
    value.length <= reviewMessageMaxLength * 2 &&
    !value.includes("\0") &&
    !/[\uD800-\uDFFF]/u.test(value) &&
    [...value].length <= reviewMessageMaxLength &&
    [...value.trim()].length >= reviewMessageMinLength
  );
}
