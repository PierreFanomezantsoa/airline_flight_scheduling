import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  MinLength,
} from 'class-validator';

export class UpdateOwnProfileDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(1, 150)
  userName!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  currentPassword?: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  newPassword?: string;
}
