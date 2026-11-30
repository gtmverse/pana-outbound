from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('expenses', '0013_delete_vendor'),
    ]

    operations = [
        migrations.AddField(
            model_name='invoice',
            name='s3_key',
            field=models.CharField(
                blank=True,
                default='',
                help_text='S3 object key used for Textract processing',
                max_length=500,
            ),
        ),
    ]
