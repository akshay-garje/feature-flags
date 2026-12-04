import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class RuleDto {
  @Matches(/^[a-zA-Z][\w.-]{0,49}$/)
  attribute: string;

  @IsIn(['in', 'not_in'])
  op: 'in' | 'not_in';

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(100, { each: true })
  values: string[];
}

class FlagFields {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  rollout?: number;

  // all rules must match (AND)
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => RuleDto)
  rules?: RuleDto[];
}

export class CreateFlagDto extends FlagFields {
  @Matches(/^[a-z0-9][a-z0-9-]{0,62}$/, {
    message: 'key must be lowercase letters, digits and dashes',
  })
  key: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;
}

export class UpdateFlagDto extends FlagFields {
  // the version the client last saw; a mismatch is a 409
  @IsInt()
  version: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;
}
