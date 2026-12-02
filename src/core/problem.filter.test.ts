import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { toProblem } from './problem.filter.js';

describe('problem responses', () => {
  it('maps client errors and hides unexpected errors', () => {
    expect(toProblem(new BadRequestException('Invalid input'))).toMatchObject({
      status: 400,
      detail: 'Invalid input',
    });
    expect(JSON.stringify(toProblem(new Error('secret')))).not.toContain(
      'secret',
    );
    expect(toProblem(new Error('secret')).status).toBe(500);
  });
});
