import { IsEnum, IsString, Length } from 'class-validator';
import { FlightStatus } from '../../common/enums/airline.enums';

export class ChangeFlightStatusDto {
  @IsEnum(FlightStatus)
  status!: FlightStatus;

  @IsString()
  @Length(3, 500)
  reason!: string;
}
