/** the rows or the columns of a sheet, most of them one size, and where each one is */
export class Axis {
  private odd: number[];
  private gone: number[] = [];

  constructor(
    readonly usual: number,
    private sizes: Map<number, number>,
    readonly last: number,
  ) {
    this.odd = [...sizes.keys()].sort((a, b) => a - b);
    let sum = 0;
    for (const i of this.odd) {
      sum += (sizes.get(i) ?? usual) - usual;
      this.gone.push(sum);
    }
  }

  size = (i: number): number => this.sizes.get(i) ?? this.usual;

  /** how far from the edge this one begins */
  start(i: number): number {
    let [low, high] = [0, this.odd.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.odd[middle] ?? 0) < i) low = middle + 1;
      else high = middle;
    }
    return (i - 1) * this.usual + (this.gone[low - 1] ?? 0);
  }

  /** which one is that far from the edge */
  at(far: number): number {
    let [low, high] = [1, this.last];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.start(middle) <= far) low = middle;
      else high = middle - 1;
    }
    return low;
  }
}
